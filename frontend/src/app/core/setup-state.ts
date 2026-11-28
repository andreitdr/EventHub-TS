import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { SetupStatus } from './models';

@Injectable({ providedIn: 'root' })
export class SetupState {
  private readonly http = inject(HttpClient);
  readonly status = signal<SetupStatus | null>(null);
  readonly required = signal(false);

  async load(): Promise<SetupStatus> {
    const status = await firstValueFrom(this.http.get<SetupStatus>('/api/setup/status'));
    this.status.set(status);
    this.required.set(status.setupRequired);
    return status;
  }
}
