import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
import {
  PoolProjectionInput,
  projectPoolCandidatesToCatalog,
  seedDw101AcceptanceFixture,
  syncVerifiedCatalogBundle,
  VerifiedCatalogBundle,
} from './catalog/bridge';

function usage(): never {
  console.error(
    'Usage:\n' +
    '  npm run api:catalog-sync -- --bundle <verified-bundle.json>\n' +
    '  npm run api:catalog-sync -- --project-pool <pool-projection.json>\n' +
    '  npm run api:catalog-sync -- --acceptance-fixture [--eligible-user-id <userId>]',
  );
  process.exit(2);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) usage();

  const db = new PrismaClient();
  try {
    if (args[0] === '--bundle' && args[1]) {
      const bundle = JSON.parse(readFileSync(args[1], 'utf8')) as VerifiedCatalogBundle;
      const summary = await syncVerifiedCatalogBundle(db, bundle);
      console.log(JSON.stringify(summary, null, 2));
      return;
    }
    if (args[0] === '--project-pool' && args[1]) {
      const input = JSON.parse(readFileSync(args[1], 'utf8')) as PoolProjectionInput;
      const summary = await projectPoolCandidatesToCatalog(db, input);
      console.log(JSON.stringify(summary, null, 2));
      return;
    }
    if (args[0] === '--acceptance-fixture') {
      const eligibleUserIds: string[] = [];
      for (let i = 1; i < args.length; i += 1) {
        const next = args[i + 1];
        if (args[i] === '--eligible-user-id' && next) {
          eligibleUserIds.push(next);
          i += 1;
        } else {
          usage();
        }
      }
      const summary = await seedDw101AcceptanceFixture(db, { eligibleUserIds });
      console.log(JSON.stringify(summary, null, 2));
      return;
    }
    usage();
  } finally {
    await db.$disconnect();
  }
}

void main();
