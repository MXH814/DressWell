import { Controller } from '@nestjs/common';
import { advisorPatch } from './advisor.generated';
import { Db, fingerprint } from './db';
import { Api, Call, Input, Schema } from './http/contract';
import { Problem } from './http/errors';

type Result = { ok: true; data: Schema['AdvisorSnapshot'] } |
  { ok: false; status: number; code: string; message: string };

function unwrap([{ result }]: [{ result: Result }]) {
  if (!result.ok) throw new Problem(result.status, result.code, result.message);
  return result.data;
}

// Share the transaction, version checks and ranking query with the native Edge API.
@Controller()
export class AdvisorController {
  constructor(private readonly db: Db) {}

  @Api('submitAdvisorTurn')
  async submit(@Input() req: Call<'submitAdvisorTurn'>) {
    const input = { body: req.body, advisor: advisorPatch(req.body.text),
      idempotencyKey: req.key, fingerprint: fingerprint(req) };
    return unwrap(await this.db.$queryRaw`SELECT public.dresswell_api_call(
      ${req.operation}, ${JSON.stringify(req.actor)}::jsonb, ${JSON.stringify(input)}::jsonb) AS result`);
  }

  @Api('getAdvisorSnapshot')
  async read(@Input() req: Call<'getAdvisorSnapshot'>) {
    return unwrap(await this.db.$queryRaw`SELECT public.dresswell_api_read(
      ${req.operation}, ${JSON.stringify(req.actor)}::jsonb, ${JSON.stringify({ path: req.path })}::jsonb) AS result`);
  }
}
