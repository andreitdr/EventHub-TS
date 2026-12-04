import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { loadAppConfig } from './config/app-config.js';
import { ConfigStore, ensureGeneratedSecrets } from './config/config-store.js';
import { runSetupMode } from './setup/database/setup-mode.module.js';

async function bootstrap() {
  const port = Number(process.env.PORT ?? 3000);
  const store = new ConfigStore();
  ensureGeneratedSecrets(store);

  // Without a database, first serve the database step of /setup; it saves the connection in the config file.
  const config = loadAppConfig(process.env, store.read());
  if (!config.db) await runSetupMode(config, store, port);

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app, { swagger: true });
  await app.listen(port, '0.0.0.0');
}
await bootstrap();
