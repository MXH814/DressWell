"""Idempotent, version-specific index import into a disposable local test stack."""
import argparse
import json
import math
import os
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb

ROOT = Path(__file__).resolve().parents[2]
UPSERT = """
INSERT INTO public."ProductImageEmbedding"
(id, "productId", "embeddingKind", "sourceImageUrl", provider, "modelName", dimension, vector, "preprocessMeta")
SELECT 'dw_mp1_' || p.id, p.id, 'visual', p."sourceImageUrl", 'mediapipe', 'mobilenet-v3-small-1',
       1024, x.vector, jsonb_build_object('sourceSha256', x.sha256)
FROM jsonb_to_recordset(%s::jsonb)
  AS x(platform text, "externalId" text, "imageUrl" text, vector float8[], sha256 text)
JOIN public."Product" p ON x.platform = p.platform AND x."externalId" = p."externalId"
  AND x."imageUrl" = p."sourceImageUrl"
ON CONFLICT (id) DO UPDATE SET vector = EXCLUDED.vector, "sourceImageUrl" = EXCLUDED."sourceImageUrl",
  "preprocessMeta" = EXCLUDED."preprocessMeta", "createdAt" = now()
WHERE "ProductImageEmbedding".provider = EXCLUDED.provider
  AND "ProductImageEmbedding"."modelName" = EXCLUDED."modelName"
  AND "ProductImageEmbedding"."productId" = EXCLUDED."productId"
  AND ("ProductImageEmbedding".vector IS DISTINCT FROM EXCLUDED.vector
    OR "ProductImageEmbedding"."sourceImageUrl" IS DISTINCT FROM EXCLUDED."sourceImageUrl"
    OR "ProductImageEmbedding"."preprocessMeta" IS DISTINCT FROM EXCLUDED."preprocessMeta")
"""


def read_rows(source):
    with source.open() as f:
        for line in f:
            row = json.loads(line)
            v = row['vector']
            if len(v) != 1024 or not math.isclose(sum(x*x for x in v), 1, abs_tol=0.002):
                raise ValueError('Unnormalized or incompatible vector')
            yield row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--seed-sample', action='store_true')
    args = parser.parse_args()
    url = os.environ['DW_LOCAL_TEST_URL']
    cfg = psycopg.conninfo.conninfo_to_dict(url)
    if (cfg.get('host') != '127.0.0.1' or cfg.get('port') != '55222' or
            cfg.get('dbname') != 'postgres' or set(cfg) - {'host', 'port', 'user', 'password', 'dbname'}):
        raise ValueError('Only the loopback test stack is supported')
    with psycopg.connect(url, hostaddr='127.0.0.1') as conn:
        if args.seed_sample:
            conn.execute((ROOT / 'infra/aidap/product-pool.sql').read_text())
            sample = json.loads((ROOT / 'data/products.sample.json').read_text())
            conn.execute('SELECT id FROM public.dresswell_import_products(%s)', (Jsonb(sample),))
        rows = list(read_rows(args.source))
        changed = 0
        for i in range(0, len(rows), 50):
            changed += conn.execute(UPSERT, (Jsonb(rows[i:i + 50]),)).rowcount
        print('Input', len(rows), 'inserted or changed', changed)


if __name__ == '__main__':
    main()
