import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { ENTITIES, MIGRATIONS } from './entities.js';

/**
 * PostgreSQL connection. Pending migrations run at startup, before the app accepts requests.
 * `synchronize` is off: the schema only changes through migrations.
 */
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        type: 'postgres' as const,
        host: config.db.host,
        port: config.db.port,
        database: config.db.name,
        username: config.db.user,
        password: config.db.password,
        entities: ENTITIES,
        migrations: MIGRATIONS,
        migrationsRun: true,
        synchronize: false,
        extra: { max: 20 },
      }),
    }),
  ],
})
export class DatabaseModule {}
