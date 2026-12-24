import { OPENAPI_CONTRACT } from "./contract.generated.ts";
import { ApiProblem, invalidField } from "./domain.ts";

export type Role = "public" | "authenticated" | "member" | "quote_maintainer";

export interface RouteMatch {
  operation: string;
  role: Role;
  status: number;
  hasBody: boolean;
  keyed: boolean;
  path: Record<string, string>;
  query: Record<string, string | number>;
  idempotencyKey?: string;
}

interface JsonSchema {
  $ref?: string;
  type?: string | readonly string[];
  const?: unknown;
  enum?: readonly unknown[];
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  format?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  items?: JsonSchema;
  minProperties?: number;
  required?: readonly string[];
  dependentRequired?: Readonly<Record<string, readonly string[]>>;
  properties?: Readonly<Record<string, JsonSchema>>;
  additionalProperties?: boolean | JsonSchema;
  allOf?: readonly JsonSchema[];
  anyOf?: readonly JsonSchema[];
  oneOf?: readonly JsonSchema[];
}

interface ValidationError {
  instancePath: string;
  keyword: string;
  missingProperty?: string;
}

interface ContractParam {
  name: string;
  in: string;
  required: boolean;
  schema: JsonSchema;
}

interface CompiledRoute {
  operation: string;
  method: string;
  regex: RegExp;
  pathNames: string[];
  role: Role;
  status: number;
  parameters: readonly ContractParam[];
  bodySchema: JsonSchema | null;
  keyed: boolean;
}

const SCHEMAS = OPENAPI_CONTRACT.schemas as Readonly<Record<string, JsonSchema>>;

// Match ajv-formats email, uuid, uri rules while keeping zero external runtime dependencies.
const UUID_RE =
  /^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const EMAIL_RE =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i;
const URI_SCHEME_RE = /^[a-z][a-z0-9+\-.]*:/i;

// JSON Schema Draft 2020-12 defines minLength/maxLength in Unicode code points, not UTF-16 code units.
function codePointLength(str: string): number {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    count++;
  }
  return count;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === "object") {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA);
    const keysB = Object.keys(objB);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(objB, k)) return false;
      if (!deepEqual(objA[k], objB[k])) return false;
    }
    return true;
  }
  return false;
}

function matchesType(value: unknown, typeName: string): boolean {
  switch (typeName) {
    case "null":
      return value === null;
    case "boolean":
      return typeof value === "boolean";
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        Number.isInteger(value)
      );
    case "array":
      return Array.isArray(value);
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value);
    default:
      return false;
  }
}

function matchesFormat(value: string, format: string): boolean {
  switch (format) {
    case "uuid":
      return UUID_RE.test(value);
    case "email":
      return EMAIL_RE.test(value);
    case "uri":
      return URI_SCHEME_RE.test(value) && !/\s/.test(value) && URL.canParse(value);
    case "password":
      return true;
    default:
      return true;
  }
}

function resolveSchema(schema: JsonSchema): JsonSchema {
  let cur = schema;
  while (typeof cur.$ref === "string") {
    const prefix = "#/components/schemas/";
    if (!cur.$ref.startsWith(prefix)) {
      throw new Error("Unsupported $ref: " + cur.$ref);
    }
    const target = SCHEMAS[cur.$ref.slice(prefix.length)];
    if (!target) {
      throw new Error("Unknown schema $ref: " + cur.$ref);
    }
    cur = target;
  }
  return cur;
}

function validateSchema(
  rawSchema: JsonSchema,
  value: unknown,
  instancePath = "",
): ValidationError | null {
  const schema = resolveSchema(rawSchema);

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(value, t))) {
      return { instancePath, keyword: "type" };
    }
  }

  if ("const" in schema && !deepEqual(value, schema.const)) {
    return { instancePath, keyword: "const" };
  }

  if (schema.enum !== undefined && !schema.enum.some((item) => deepEqual(value, item))) {
    return { instancePath, keyword: "enum" };
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined || schema.maxLength !== undefined) {
      const len = codePointLength(value);
      if (schema.minLength !== undefined && len < schema.minLength) {
        return { instancePath, keyword: "minLength" };
      }
      if (schema.maxLength !== undefined && len > schema.maxLength) {
        return { instancePath, keyword: "maxLength" };
      }
    }
    if (schema.pattern !== undefined) {
      const re = new RegExp(schema.pattern, "u");
      if (!re.test(value)) {
        return { instancePath, keyword: "pattern" };
      }
    }
    if (schema.format !== undefined && !matchesFormat(value, schema.format)) {
      return { instancePath, keyword: "format" };
    }
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      return { instancePath, keyword: "minimum" };
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      return { instancePath, keyword: "maximum" };
    }
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      return { instancePath, keyword: "exclusiveMinimum" };
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      return { instancePath, keyword: "minItems" };
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      return { instancePath, keyword: "maxItems" };
    }
    if (schema.uniqueItems) {
      for (let i = 0; i < value.length; i++) {
        for (let j = i + 1; j < value.length; j++) {
          if (deepEqual(value[i], value[j])) {
            return { instancePath, keyword: "uniqueItems" };
          }
        }
      }
    }
    if (schema.items !== undefined) {
      for (let i = 0; i < value.length; i++) {
        const err = validateSchema(schema.items, value[i], `${instancePath}/${i}`);
        if (err) return err;
      }
    }
  }

  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const ownKeys = Object.keys(obj);
    if (schema.minProperties !== undefined && ownKeys.length < schema.minProperties) {
      return { instancePath, keyword: "minProperties" };
    }
    if (schema.required !== undefined) {
      for (const reqKey of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(obj, reqKey)) {
          return { instancePath, keyword: "required", missingProperty: reqKey };
        }
      }
    }
    if (schema.dependentRequired !== undefined) {
      for (const [prop, deps] of Object.entries(schema.dependentRequired)) {
        if (Object.prototype.hasOwnProperty.call(obj, prop)) {
          for (const dep of deps) {
            if (!Object.prototype.hasOwnProperty.call(obj, dep)) {
              return {
                instancePath,
                keyword: "dependentRequired",
                missingProperty: dep,
              };
            }
          }
        }
      }
    }
    const props = schema.properties ?? {};
    for (const key of ownKeys) {
      if (Object.prototype.hasOwnProperty.call(props, key)) {
        const err = validateSchema(props[key], obj[key], `${instancePath}/${key}`);
        if (err) return err;
      } else if (schema.additionalProperties === false) {
        return { instancePath: `${instancePath}/${key}`, keyword: "additionalProperties" };
      } else if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
        const err = validateSchema(
          schema.additionalProperties,
          obj[key],
          `${instancePath}/${key}`,
        );
        if (err) return err;
      }
    }
  }

  if (schema.allOf !== undefined) {
    for (const sub of schema.allOf) {
      const err = validateSchema(sub, value, instancePath);
      if (err) return err;
    }
  }

  if (schema.anyOf !== undefined) {
    let firstErr: ValidationError | null = null;
    let passed = false;
    for (const sub of schema.anyOf) {
      const err = validateSchema(sub, value, instancePath);
      if (!err) {
        passed = true;
        break;
      }
      if (!firstErr) firstErr = err;
    }
    if (!passed) return firstErr ?? { instancePath, keyword: "anyOf" };
  }

  if (schema.oneOf !== undefined) {
    let matches = 0;
    let firstErr: ValidationError | null = null;
    for (const sub of schema.oneOf) {
      const err = validateSchema(sub, value, instancePath);
      if (!err) matches++;
      else if (!firstErr) firstErr = err;
    }
    if (matches !== 1) return firstErr ?? { instancePath, keyword: "oneOf" };
  }

  return null;
}

function buildPathRegex(template: string): { regex: RegExp; pathNames: string[] } {
  const pathNames: string[] = [];
  const escaped = template.replace(/[.*+?^${}()|[\]\\]/g, (ch) => {
    if (ch === "{" || ch === "}") return ch;
    return "\\" + ch;
  });
  const pattern = escaped.replace(/\{(\w+)\}/g, (_, name: string) => {
    pathNames.push(name);
    return "([^/]+)";
  });
  return {
    regex: new RegExp(`^/api/v1${pattern}$`),
    pathNames,
  };
}

const COMPILED_ROUTES: CompiledRoute[] = OPENAPI_CONTRACT.operations.map((op) => {
  const { regex, pathNames } = buildPathRegex(op.path);
  const parameters = op.parameters as readonly ContractParam[];
  return {
    operation: op.operation,
    method: op.method,
    regex,
    pathNames,
    role: op.role as Role,
    status: op.status,
    parameters,
    bodySchema: op.bodySchema as JsonSchema | null,
    keyed: parameters.some(
      (p) => p.in === "header" && p.name.toLowerCase() === "idempotency-key",
    ),
  };
});

const ROUTES_BY_OP = new Map<string, CompiledRoute>(
  COMPILED_ROUTES.map((r) => [r.operation, r]),
);

export function matchRoute(
  method: string,
  apiPath: string,
  url: URL,
  headers: Headers,
): RouteMatch | null {
  const normalized = apiPath.length > 1 ? apiPath.replace(/\/+$/, "") : apiPath;
  for (const def of COMPILED_ROUTES) {
    if (def.method !== method) continue;
    const m = def.regex.exec(normalized);
    if (!m) continue;

    const rawPath: Record<string, string> = {};
    for (let i = 0; i < def.pathNames.length; i++) {
      const name = def.pathNames[i];
      try {
        rawPath[name] = decodeURIComponent(m[i + 1]);
      } catch {
        invalidField(name, "参数格式或范围不符合要求。");
      }
    }

    const query: Record<string, string | number> = {};
    let idempotencyKey: string | undefined;

    for (const param of def.parameters) {
      const raw =
        param.in === "header"
          ? headers.get(param.name)
          : param.in === "path"
            ? rawPath[param.name]
            : url.searchParams.get(param.name);

      if (raw === null || raw === undefined) {
        if (!param.required) continue;
        invalidField(param.name, "请提供有效的参数。");
      }
      const resolved = resolveSchema(param.schema);
      const parsed: string | number =
        resolved.type === "integer" && /^\d+$/.test(raw) ? Number(raw) : raw;
      const err = validateSchema(param.schema, parsed);
      if (
        err ||
        (typeof parsed === "number" && !Number.isSafeInteger(parsed))
      ) {
        invalidField(param.name, "参数格式或范围不符合要求。");
      }
      if (param.in === "query") query[param.name] = parsed;
      if (param.in === "header" && param.name === "Idempotency-Key") {
        idempotencyKey = raw;
      }
    }

    return {
      operation: def.operation,
      role: def.role,
      status: def.status,
      hasBody: def.bodySchema !== null,
      keyed: def.keyed,
      path: rawPath,
      query,
      idempotencyKey,
    };
  }
  return null;
}

export function validateBody(
  operation: string,
  rawBody: unknown,
  hasBody: boolean,
): Record<string, unknown> {
  const def = ROUTES_BY_OP.get(operation);
  if (!hasBody || !def?.bodySchema) {
    if (
      rawBody !== undefined &&
      rawBody !== null &&
      !(
        typeof rawBody === "object" &&
        !Array.isArray(rawBody) &&
        Object.keys(rawBody as Record<string, unknown>).length === 0
      )
    ) {
      invalidField("body", "此操作无需请求体。");
    }
    return {};
  }

  const err = validateSchema(def.bodySchema, rawBody);
  if (err) {
    if (operation === "createImageUpload") {
      if (err.instancePath === "/contentType") {
        throw new ApiProblem(400, "INVALID_IMAGE_TYPE", "不支持此图片格式。");
      }
      if (err.keyword === "maximum") {
        throw new ApiProblem(413, "IMAGE_TOO_LARGE", "图片不能超过 15 MiB。");
      }
    }
    const field =
      err.instancePath.replace(/^\//, "").replaceAll("/", ".") ||
      err.missingProperty ||
      "body";
    invalidField(field, "请检查字段类型、完整性和取值范围。");
  }

  const body = rawBody as Record<string, unknown>;
  if (operation === "putWardrobeMeasurements") {
    const items = body.items as Array<{ dimension: string; form: string }>;
    const keys = items.map((m) => `${m.dimension}/${m.form}`);
    if (new Set(keys).size !== keys.length) {
      invalidField("items", "同一维度和测量形式不能重复。");
    }
  }
  return body;
}
