import { Injectable } from '@nestjs/common';
import { filter, map, type Observable, Subject } from 'rxjs';

/**
 * Tells open streams (SSE) that a session ended, so they can close: guards only run when a stream opens.
 */
@Injectable()
export class SessionEvents {
  private readonly revoked = new Subject<{ sessionIds: string[] }>();

  emitRevoked(sessionIds: string[]) {
    if (sessionIds.length) this.revoked.next({ sessionIds });
  }

  /** Emits once when the given session is revoked. */
  revokedSession(sessionId: string): Observable<void> {
    return this.revoked.pipe(
      filter((e) => e.sessionIds.includes(sessionId)),
      map(() => undefined),
    );
  }
}
