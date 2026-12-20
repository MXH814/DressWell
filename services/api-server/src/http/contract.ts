import { applyDecorators, createParamDecorator, ExecutionContext, HttpCode, RequestMapping, RequestMethod, SetMetadata } from '@nestjs/common';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import type { Request } from 'express';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { components, operations } from './openapi';
import { invalid, Problem } from './errors';

export type Schema = components['schemas'];
export type Operation = keyof operations;
export type Actor = Schema['CurrentUser'] & { authUserId: string };
type Body<K extends Operation> = operations[K] extends { requestBody: { content: { 'application/json': infer T } } } ? T : undefined;
export interface Call<K extends Operation = Operation> {
  operation: K;
  actor: Actor;
  token: string;
  key?: string;
  path: NonNullable<operations[K]['parameters']['path']>;
  query: NonNullable<operations[K]['parameters']['query']>;
  body: Body<K>;
}
export const Input = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().call);

interface Parameter { in: 'path' | 'header' | 'query'; name: string; required?: boolean; schema: Record<string, unknown> }
type Ref = { $ref: string };
interface Endpoint {
  operationId: Operation;
  security?: unknown[];
  'x-role'?: 'authenticated' | 'quote_maintainer';
  parameters?: (Parameter | Ref)[];
  requestBody?: Ref;
  responses: Record<string, Ref>;
}

const contract = parse(readFileSync(join(__dirname, '../../openapi.yaml'), 'utf8'));
export const garmentCategories: ReadonlySet<string> = new Set(contract.components.schemas.GarmentCategory.enum);
const ajv = new Ajv2020({ strict: false, allErrors: false, ownProperties: true });
addFormats(ajv);
ajv.addSchema(contract, 'api');
export const validMeasurements = ajv.compile({ $ref: 'api#/components/schemas/Measurements/properties/items' });

function compile(method: string, url: string, endpoint: Endpoint, inherited: (Parameter | Ref)[]) {
  const parameters = [...inherited, ...(endpoint.parameters ?? [])].map((p): Parameter =>
    '$ref' in p ? contract.components.parameters[p.$ref.split('/').pop()!] : p,
  );
  const checks = parameters.map(p => ({
    ...p,
    valid: ajv.compile(p.schema.$ref ? { $ref: 'api' + p.schema.$ref } : p.schema),
  }));
  const ref = endpoint.requestBody?.$ref;
  const validate = ref && ajv.getSchema('api' + ref + '/content/application~1json/schema');
  if (ref && !validate) throw new Error('Missing body schema for ' + url);
  const status = Number(Object.keys(endpoint.responses).find(code => code.startsWith('2')));
  const role = endpoint.security?.length === 0 ? 'public' : endpoint['x-role'] ?? 'member';
  return {
    role, status, method: RequestMethod[method.toUpperCase() as keyof typeof RequestMethod],
    path: url.replace(/\{(\w+)\}/g, ':$1'),
    read(req: Request) {
      const query: Record<string, unknown> = {};
      let key: string | undefined;
      for (const p of checks) {
        const value = p.in === 'header' ? req.get(p.name) : p.in === 'path' ? req.params[p.name] : req.query[p.name];
        if (value === undefined && !p.required) continue;
        if (typeof value !== 'string') invalid(p.name, '请提供有效的参数。');
        const parsed = p.schema.type === 'integer' && /^\d+$/.test(value) ? Number(value) : value;
        if (!p.valid(parsed) || (typeof parsed === 'number' && !Number.isSafeInteger(parsed))) {
          invalid(p.name, '参数格式或范围不符合要求。');
        }
        if (p.in === 'query') query[p.name] = parsed;
        if (p.in === 'header' && p.name === 'Idempotency-Key') key = value;
      }
      if (validate && !validate(req.body)) {
        const err = validate.errors?.[0];
        if (endpoint.operationId === 'createImageUpload') {
          if (err?.instancePath === '/contentType') throw new Problem(400, 'INVALID_IMAGE_TYPE', '不支持此图片格式。');
          if (err?.keyword === 'maximum') throw new Problem(413, 'IMAGE_TOO_LARGE', '图片不能超过 15 MiB。');
        }
        const field = err?.instancePath.replace(/^\//, '').replaceAll('/', '.') || err?.params.missingProperty || 'body';
        invalid(field, '请检查字段类型、完整性和取值范围。');
      }
      if (!validate && req.body != null && Object.keys(req.body).length) invalid('body', '此操作无需请求体。');
      return { operation: endpoint.operationId, body: req.body, query, path: req.params, key };
    },
  };
}

// Use the same IDL for routing, validation and emitted TypeScript types.
const routes = new Map<Operation, ReturnType<typeof compile>>();
for (const [url, item] of Object.entries(contract.paths) as [string, Record<string, Endpoint> & {parameters?: (Parameter | Ref)[]}][]) {
  for (const [method, endpoint] of Object.entries(item)) {
    if (method === 'parameters' || !('operationId' in endpoint)) continue;
    const op = endpoint.operationId;
    if (routes.has(op)) throw new Error('Duplicate operation: ' + op);
    routes.set(op, compile(method, url, endpoint, item.parameters ?? []));
  }
}
export const API_OPERATION = Symbol('api-operation');
export function Api(name: Operation) {
  const route = routes.get(name);
  if (!route) throw new Error('Unknown API operation: ' + name);
  return applyDecorators(
    RequestMapping({ path: route.path, method: route.method }),
    HttpCode(route.status),
    SetMetadata(API_OPERATION, route)
  );
}
export type Route = ReturnType<typeof compile>;
