import { PrismaClient } from '@prisma/client';
import { writeFileSync } from 'node:fs';
import { seedDw101AcceptanceFixture } from '../dist/src/catalog/bridge.js';
import { addGarment, requireLocalStack, testClient } from './http.mjs';

requireLocalStack();
const url = 'http://127.0.0.1:' + Number(process.env.API_SERVER_PORT) + '/api/v1';
const account = await testClient(url).member();
await addGarment(account, 'shirt', 'top', '白衬衫');
await addGarment(account, 'jeans', 'bottom', '原色牛仔裤');
await addGarment(account, 'loafers', 'shoes', '棕色乐福鞋');
await addGarment(account, 'sneakers', 'shoes', '白运动鞋');

let acceptanceFixture = null;
if (process.env.PRICE_EVIDENCE_MODE === 'acceptance_fixture') {
  const jacket = await account.call('createWardrobeItem', {
    body: { title: '旧通勤夹克', category: 'outerwear', color: '黑色', size: 'M' },
  });
  await account.call('putWardrobeMeasurements', {
    path: { itemId: jacket.itemId },
    body: {
      items: [
        { dimension: 'chest', basis: 'garment', form: 'circumference', unit: 'cm', value: 106 },
        { dimension: 'shoulder', basis: 'garment', form: 'length', unit: 'cm', value: 44.5 },
        { dimension: 'body_length', basis: 'garment', form: 'length', unit: 'cm', value: 63 },
      ],
    },
  });
  const db = new PrismaClient();
  try {
    acceptanceFixture = await seedDw101AcceptanceFixture(db, { eligibleUserIds: [account.userId] });
  } finally {
    await db.$disconnect();
  }
}

writeFileSync(
  process.argv[2],
  JSON.stringify({ ...account.credentials, ...(acceptanceFixture ? { acceptanceFixture } : {}) }, null, 2),
  { mode: 0o600, flag: 'wx' },
);
