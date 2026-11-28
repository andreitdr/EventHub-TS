import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { Attendee, Category, EventItem, EventListOptions, Location, Page, UserSummary } from '../../core/models';

export interface EventQuery {
  scope: string;
  sort: string;
  order: 'asc' | 'desc';
  q?: string;
  categoryId?: string;
  locationId?: string;
  tag?: string;
  page: number;
  pageSize: number;
}

export interface EventInput {
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  locationId: string;
  categoryId: string | null;
  capacity: number;
  tags: string[];
}

/** HTTP calls for events, registrations, locations and categories. */
@Injectable({ providedIn: 'root' })
export class EventsApi {
  private readonly http = inject(HttpClient);

  options() {
    return firstValueFrom(this.http.get<EventListOptions>('/api/events/options'));
  }

  list(q: EventQuery) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
    return firstValueFrom(this.http.get<Page<EventItem>>('/api/events', { params }));
  }

  get(id: string) {
    return firstValueFrom(this.http.get<EventItem>(`/api/events/${id}`));
  }

  create(input: EventInput) {
    return firstValueFrom(this.http.post<EventItem>('/api/events', input));
  }

  update(id: string, input: Partial<EventInput>) {
    return firstValueFrom(this.http.patch<EventItem>(`/api/events/${id}`, input));
  }

  remove(id: string) {
    return firstValueFrom(this.http.delete<void>(`/api/events/${id}`));
  }

  transfer(id: string, toUserId: string) {
    return firstValueFrom(this.http.post<EventItem>(`/api/events/${id}/transfer`, { toUserId }));
  }

  availability(locationId: string, startsAt: string, endsAt: string, excludeId?: string) {
    let params = new HttpParams().set('locationId', locationId).set('startsAt', startsAt).set('endsAt', endsAt);
    if (excludeId) params = params.set('excludeId', excludeId);
    return this.http.get<{ available: boolean; conflict: { id: string; title: string; startsAt: string; endsAt: string } | null }>(
      '/api/events/availability',
      { params },
    );
  }

  uploadCover(id: string, file: File) {
    const body = new FormData();
    body.append('file', file);
    return firstValueFrom(this.http.put<void>(`/api/events/${id}/cover`, body));
  }

  removeCover(id: string) {
    return firstValueFrom(this.http.delete<void>(`/api/events/${id}/cover`));
  }

  register(id: string) {
    return firstValueFrom(this.http.post<EventItem>(`/api/events/${id}/registrations`, {}));
  }

  cancel(id: string) {
    return firstValueFrom(this.http.delete<void>(`/api/events/${id}/registrations/me`));
  }

  attendees(id: string, page: number, pageSize: number) {
    return firstValueFrom(this.http.get<Page<Attendee>>(`/api/events/${id}/attendees`, { params: { page, pageSize } }));
  }

  locations(includeArchived = false) {
    return firstValueFrom(this.http.get<Location[]>('/api/locations', { params: { includeArchived } }));
  }

  createLocation(input: { name: string; address: string | null; maxCapacity: number | null }) {
    return firstValueFrom(this.http.post<Location>('/api/locations', input));
  }

  categories() {
    return firstValueFrom(this.http.get<Category[]>('/api/categories'));
  }

  organizers(q: string) {
    return firstValueFrom(this.http.get<Array<UserSummary & { role: string }>>('/api/users/organizers', { params: { q } }));
  }
}
