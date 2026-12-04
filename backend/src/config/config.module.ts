import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, loadAppConfig } from './app-config.js';
import { CONFIG_STORE, ConfigStore } from './config-store.js';

/**
 * Provides the validated AppConfig and the config file it was partly read from. Global on purpose:
 * configuration is infrastructure every module reads.
 */
@Global()
@Module({
  providers: [
    { provide: CONFIG_STORE, useFactory: () => new ConfigStore() },
    { provide: APP_CONFIG, inject: [CONFIG_STORE], useFactory: (store: ConfigStore) => loadAppConfig(process.env, store.read()) },
  ],
  exports: [APP_CONFIG, CONFIG_STORE],
})
export class AppConfigModule {}
