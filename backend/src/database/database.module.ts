import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { dataSourceOptions } from './connection.js';

/**
 * PostgreSQL connection. Pending migrations run at startup, before the app accepts requests.
 * `synchronize` is off: the schema only changes through migrations.
 */
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => {
        if (!config.db) throw new Error('No database is configured. Start the app through main.ts, which runs the setup page first.');
        return { ...dataSourceOptions(config.db), migrationsRun: true };
      },
    }),
  ],
})
export class DatabaseModule {}
