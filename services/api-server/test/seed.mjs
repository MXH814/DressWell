import { writeFileSync } from 'node:fs';
import { addGarment, requireLocalStack, testClient } from './http.mjs';

requireLocalStack();
const url = 'http://127.0.0.1:' + Number(process.env.API_SERVER_PORT) + '/api/v1';
const account = await testClient(url).member();
await addGarment(account, 'shirt', 'top', '白衬衫');
await addGarment(account, 'jeans', 'bottom', '原色牛仔裤');
await addGarment(account, 'loafers', 'shoes', '棕色乐福鞋');
await addGarment(account, 'sneakers', 'shoes', '白运动鞋');
writeFileSync(process.argv[2], JSON.stringify(account.credentials, null, 2), { mode: 0o600, flag: 'wx' });
