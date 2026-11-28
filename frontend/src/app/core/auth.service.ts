import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { MeResponse, Role, User } from './models';

const RANK: Record<Role, number> = { PARTICIPANT: 0, ORGANIZER: 1, ADMIN: 2 };

export interface LoginResult {
  mfaRequired: boolean;
  user: User | null;
}

/** The signed-in user as a signal. Every role check in the UI goes through hasRole(). */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly state = signal<MeResponse>({ authenticated: false, mfaPending: false, user: null });

  readonly user = computed(() => this.state().user);
  readonly authenticated = computed(() => this.state().authenticated);
  readonly mfaPending = computed(() => this.state().mfaPending);
  readonly isOrganizer = computed(() => this.hasRole('ORGANIZER'));
  readonly isAdmin = computed(() => this.hasRole('ADMIN'));

  hasRole(role: Role): boolean {
    const user = this.state().user;
    return !!user && RANK[user.role] >= RANK[role];
  }

  async refresh(): Promise<MeResponse> {
    const me = await firstValueFrom(this.http.get<MeResponse>('/api/auth/me'));
    this.state.set(me);
    return me;
  }

  setUser(user: User) {
    this.state.set({ authenticated: true, mfaPending: false, user });
  }

  clear() {
    this.state.set({ authenticated: false, mfaPending: false, user: null });
  }

  async login(username: string, password: string): Promise<LoginResult> {
    const res = await firstValueFrom(this.http.post<LoginResult>('/api/auth/login', { username, password }));
    if (res.user) this.setUser(res.user);
    else if (res.mfaRequired) this.state.set({ authenticated: false, mfaPending: true, user: null });
    return res;
  }

  async verifyMfa(code: string) {
    const res = await firstValueFrom(
      this.http.post<{ user: User; recoveryCodesLeft: number; usedRecoveryCode: boolean }>('/api/auth/mfa/verify', { code }),
    );
    this.setUser(res.user);
    return res;
  }

  async cancelMfa() {
    await firstValueFrom(this.http.post('/api/auth/cancel-mfa', {}));
    this.clear();
  }

  async register(username: string, password: string, accountType: 'PARTICIPANT' | 'ORGANIZER') {
    const res = await firstValueFrom(
      this.http.post<{ pendingApproval: boolean; user: User | null }>('/api/auth/register', { username, password, accountType }),
    );
    if (res.user) this.setUser(res.user);
    return res;
  }

  async logout() {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}));
    } finally {
      this.clear();
    }
  }

  async changePassword(currentPassword: string, newPassword: string) {
    const res = await firstValueFrom(this.http.post<{ user: User }>('/api/auth/change-password', { currentPassword, newPassword }));
    this.setUser(res.user);
  }
}
