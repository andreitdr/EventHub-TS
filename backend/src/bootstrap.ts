import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { csrfMiddleware } from './auth/csrf.middleware.js';
import { HttpErrorFilter } from './common/http-error.filter.js';
import { createValidationPipe } from './common/validation.js';
import { APP_CONFIG, type AppConfig } from './config/app-config.js';

/** HTTP setup shared by main.ts and the integration tests, so tests exercise the same middleware. */
export function configureApp(app: INestApplication, opts: { swagger?: boolean } = {}): void {
  const config = app.get<AppConfig>(APP_CONFIG);
  const express = app as NestExpressApplication;

  express.set('trust proxy', 1); // one hop: the nginx container
  express.disable('x-powered-by');
  express.useBodyParser('json', { limit: '200kb' });

  // JSON responses get a deny-all CSP; the Swagger UI pages need scripts and styles, so they get helmet's default.
  const apiHelmet = helmet({
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });
  const docsHelmet = helmet();
  app.use((req: { path: string }, res: unknown, next: () => void) =>
    (req.path.startsWith('/api/docs') ? docsHelmet : apiHelmet)(req as never, res as never, next),
  );
  app.use(cookieParser());
  app.use(csrfMiddleware({ appOrigin: config.appOrigin, secure: config.cookieSecure }));

  app.setGlobalPrefix('api');
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new HttpErrorFilter());
  app.enableShutdownHooks();

  if (opts.swagger) {
    const doc = new DocumentBuilder()
      .setTitle('EventHub API')
      .setDescription('REST API for EventHub. Authenticated with a session cookie; mutating requests need the X-XSRF-TOKEN header.')
      .setVersion('1.0')
      .addCookieAuth('eh_session')
      .build();
    SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, doc));
  }
}
