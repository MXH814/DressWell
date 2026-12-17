import { createApp } from './app';
import { config } from './config';

async function start() {
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(config.port, config.host);
}

void start();
