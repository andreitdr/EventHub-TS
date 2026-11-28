import { Module } from '@nestjs/common';
import { SessionEvents } from './session-events.js';

/** Separate from AuthModule so streaming features can listen without importing all of auth. */
@Module({ providers: [SessionEvents], exports: [SessionEvents] })
export class SessionEventsModule {}
