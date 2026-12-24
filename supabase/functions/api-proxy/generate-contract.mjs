import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
const require = createRequire(import.meta.url);
const { parse } = require("yaml");
const openapiPath = join(root, "docs/api/openapi.yaml");
const outFile = join(here, "contract.generated.ts");

const spec = parse(readFileSync(openapiPath, "utf8"));

const STRIP_META = new Set([
  "description",
  "example",
  "examples",
  "summary",
  "externalDocs",
]);

function pruneSchema(node, inPropertiesMap = false) {
  if (Array.isArray(node)) return node.map((item) => pruneSchema(item, false));
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (!inPropertiesMap && (STRIP_META.has(k) || (k === "title" && typeof v === "string"))) {
      continue;
    }
    out[k] = pruneSchema(v, k === "properties");
  }
  return out;
}

const referencedSchemas = new Set();
const visitedRefs = new Set();

function resolveRef(ref) {
  const parts = ref.replace(/^#\//, "").split("/");
  let cur = spec;
  for (const p of parts) cur = cur[p];
  return cur;
}

function collectRefs(node, inPropertiesMap = false) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((item) => collectRefs(item, false));
    return;
  }
  if (!inPropertiesMap && typeof node.$ref === "string") {
    if (visitedRefs.has(node.$ref)) return;
    visitedRefs.add(node.$ref);
    if (node.$ref.startsWith("#/components/schemas/")) {
      referencedSchemas.add(node.$ref.slice("#/components/schemas/".length));
    }
    collectRefs(resolveRef(node.$ref), false);
    return;
  }
  for (const [k, v] of Object.entries(node)) {
    if (!inPropertiesMap && (STRIP_META.has(k) || (k === "title" && typeof v === "string"))) {
      continue;
    }
    collectRefs(v, k === "properties");
  }
}

const operations = [];

for (const [url, item] of Object.entries(spec.paths)) {
  const inherited = item.parameters ?? [];
  for (const [method, ep] of Object.entries(item)) {
    if (method === "parameters" || !ep || typeof ep !== "object" || !ep.operationId) {
      continue;
    }
    const params = [...inherited, ...(ep.parameters ?? [])].map((p) =>
      "$ref" in p ? resolveRef(p.$ref) : p
    );
    const cleanedParams = params.map((p) => {
      collectRefs(p.schema);
      return {
        name: p.name,
        in: p.in,
        required: Boolean(p.required),
        schema: pruneSchema(p.schema),
      };
    });

    let bodySchema = null;
    if (ep.requestBody) {
      const rb = "$ref" in ep.requestBody ? resolveRef(ep.requestBody.$ref) : ep.requestBody;
      const rawBodySchema = rb.content["application/json"].schema;
      collectRefs(rawBodySchema);
      bodySchema = pruneSchema(rawBodySchema);
    }

    const status = Number(
      Object.keys(ep.responses).find((code) => String(code).startsWith("2")),
    );
    const role = Array.isArray(ep.security) && ep.security.length === 0
      ? "public"
      : (ep["x-role"] ?? "member");

    operations.push({
      operation: ep.operationId,
      method: method.toUpperCase(),
      path: url,
      role,
      status,
      parameters: cleanedParams,
      bodySchema,
    });
  }
}

const schemas = {};
for (const name of [...referencedSchemas].sort()) {
  schemas[name] = pruneSchema(spec.components.schemas[name]);
}

const payload = {
  openapiVersion: spec.info?.version ?? "unknown",
  schemas,
  operations,
};

const content = `// Auto-generated from docs/api/openapi.yaml by generate-contract.mjs.
// Do not edit manually; re-run \`node supabase/functions/api-proxy/generate-contract.mjs\`.
export const OPENAPI_CONTRACT = ${JSON.stringify(payload, null, 2)} as const;
`;

if (process.argv.includes("--check")) {
  const existing = readFileSync(outFile, "utf8");
  if (existing !== content) {
    console.error("contract.generated.ts is out of sync with docs/api/openapi.yaml");
    process.exit(1);
  }
  console.log("contract.generated.ts matches docs/api/openapi.yaml (" + operations.length + " operations).");
} else {
  writeFileSync(outFile, content, "utf8");
  console.log(
    "Generated",
    outFile,
    "(" + operations.length + " operations, " + Object.keys(schemas).length + " schemas, " + content.length + " bytes)",
  );
}
