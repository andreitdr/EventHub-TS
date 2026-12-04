import { type DynamicModule, Logger, Module, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { configureApp } from '../../bootstrap.js';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import { CONFIG_STORE, type ConfigStore } from '../../config/config-store.js';
import { SetupTokenGuard, SetupTokenHolder } from '../setup-token.js';
import { BundledDatabase } from './bundled-database.js';
import { DatabaseSetupController, SetupModeHealthController } from './database-setup.controller.js';
import { DiscoveryService } from './discovery.service.js';
import { ProvisionerService } from './provisioner.service.js';
import { SetupCompletion } from './setup-completion.js';

/**
 * The app while no database is configured: only the health check and the database step of /setup.
 * No TypeORM here, so it starts without a database.
 */
@Module({})
export class SetupModeModule implements OnApplicationBootstrap {
  constructor(private readonly tokens: SetupTokenHolder) {}

  static register(config: AppConfig, store: ConfigStore, completion: SetupCompletion): DynamicModule {
    return {
      module: SetupModeModule,
      imports: [ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }] })],
      controllers: [DatabaseSetupController, SetupModeHealthController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: CONFIG_STORE, useValue: store },
        { provide: SetupCompletion, useValue: completion },
        SetupTokenHolder,
        SetupTokenGuard,
        BundledDatabase,
        DiscoveryService,
        ProvisionerService,
        ThrottlerGuard,
        { provide: APP_GUARD, useExisting: ThrottlerGuard },
      ],
    };
  }

  onApplicationBootstrap() {
    this.tokens.issue();
  }
}

/**
 * Serves the database step of setup on `port` until it is done, then shuts that app down so the caller can start
 * the full app on the same port.
 */
export async function runSetupMode(config: AppConfig, store: ConfigStore, port: number): Promise<void> {
  const logger = new Logger('Setup');
  logger.warn('No database is configured yet: serving the setup page. Open the app in a browser to continue.');
  const completion = new SetupCompletion();
  const app = await NestFactory.create<NestExpressApplication>(SetupModeModule.register(config, store, completion));
  configureApp(app);
  await app.listen(port, '0.0.0.0');
  await completion.done;
  await app.close();
  logger.log('Database configured. Starting EventHub.');
}
