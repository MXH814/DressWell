import { modelConfig } from './stylist.generated';

function required(key: string) {
  const value = process.env[key]?.trim();
  if (!value) throw new Error('Missing ' + key);
  return value;
}

export const config = {
  vision: modelConfig(name => process.env[name], 'VISION'),
  chat: modelConfig(name => process.env[name], 'CHAT'),
  supabase: required('SUPABASE_URL').replace(/\/+$/, ''),
  anon: required('SUPABASE_ANON_KEY'),
  service: required('SUPABASE_SERVICE_ROLE_KEY'),
  bucket: process.env.SUPABASE_STORAGE_BUCKET_USER_PHOTOS || 'dresswell-user-photos',
  evidenceMode: process.env.PRICE_EVIDENCE_MODE === 'acceptance_fixture'
    ? 'acceptance_fixture' : 'verified_snapshot',
  port: Number(process.env.API_SERVER_PORT || process.env.PORT || '8000'),
  host: process.env.API_SERVER_HOST || '0.0.0.0',
} as const;

if (process.env.NODE_ENV === 'production' && config.evidenceMode === 'acceptance_fixture') {
  throw new Error('Simulated quotes are disabled in production.');
}
