import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { firstValueFrom } from 'rxjs';
import { apiError, applyServerErrors } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import type { Location } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { FieldErrors } from '../../shared/field-errors';
import { wholeNumber } from '../../shared/validators';
import { EventsApi } from '../events/events-api';
import { LocationDialog } from './location-dialog';

/** The shared list of places. Organizers add; admins also rename, set limits and archive. */
@Component({
  selector: 'app-locations-page',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSlideToggleModule, MatProgressBarModule, FieldErrors],
  template: `
    <header class="page-head">
      <div class="grow">
        <h1 class="page-title">Locations</h1>
        <p class="muted">Events pick a place from this list, so overlapping bookings can be caught.</p>
      </div>
      @if (auth.isAdmin()) {
        <mat-slide-toggle [checked]="showArchived()" (change)="showArchived.set($event.checked); load()">Show archived</mat-slide-toggle>
      }
      <button matButton="filled" (click)="add()"><mat-icon>add_location</mat-icon>New location</button>
    </header>
    @if (loading()) { <mat-progress-bar mode="indeterminate" aria-label="Loading" /> }
    @if (error()) { <div class="form-error" role="alert"><mat-icon>error</mat-icon><div>{{ error() }}</div></div> }

    <div class="table-wrap card" style="padding: 0">
      <table class="data">
        <thead><tr><th scope="col">Name</th><th scope="col">Address</th><th scope="col" class="num">Max people</th>@if (auth.isAdmin()) { <th scope="col"><span class="sr-only">Actions</span></th> }</tr></thead>
        <tbody>
          @for (l of locations(); track l.id) {
            @if (editingId() === l.id) {
              <tr>
                <td colspan="4">
                  <form [formGroup]="form" (ngSubmit)="save(l)" class="field-row" novalidate>
                    <mat-form-field><mat-label>Name</mat-label><input matInput formControlName="name" required /><mat-error><app-field-errors [control]="form.controls.name" label="Name" /></mat-error></mat-form-field>
                    <mat-form-field><mat-label>Address</mat-label><input matInput formControlName="address" /><mat-error><app-field-errors [control]="form.controls.address" label="Address" /></mat-error></mat-form-field>
                    <mat-form-field><mat-label>Max people</mat-label><input matInput type="number" formControlName="maxCapacity" /><mat-error><app-field-errors [control]="form.controls.maxCapacity" label="Maximum" /></mat-error></mat-form-field>
                    <button matButton="filled" type="submit">Save</button>
                    <button matButton type="button" (click)="editingId.set(null)">Cancel</button>
                  </form>
                </td>
              </tr>
            } @else {
              <tr [class.muted]="l.archived">
                <td>{{ l.name }} @if (l.archived) { <span class="chip">Archived</span> }</td>
                <td>{{ l.address ?? '—' }}</td>
                <td class="num">{{ l.maxCapacity ?? 'No limit' }}</td>
                @if (auth.isAdmin()) {
                  <td class="num">
                    <button matIconButton (click)="edit(l)" [attr.aria-label]="'Edit ' + l.name"><mat-icon>edit</mat-icon></button>
                    <button matButton (click)="toggleArchive(l)">{{ l.archived ? 'Restore' : 'Archive' }}</button>
                  </td>
                }
              </tr>
            }
          } @empty {
            <tr><td colspan="4" class="muted">No locations yet. Add the first one.</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class LocationsPage {
  private readonly api = inject(EventsApi);
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly auth = inject(AuthService);

  protected readonly locations = signal<Location[]>([]);
  protected readonly showArchived = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(100)]],
    address: ['', Validators.maxLength(300)],
    maxCapacity: this.fb.control<number | null>(null, wholeNumber(1, 100_000, 'Maximum')),
  });

  ngOnInit() {
    void this.load();
  }

  protected async load() {
    this.loading.set(true);
    try {
      this.locations.set(await this.api.locations(this.showArchived()));
      this.error.set(null);
    } catch (e) {
      this.error.set(apiError(e).message);
    } finally {
      this.loading.set(false);
    }
  }

  protected async add() {
    if (await LocationDialog.open(this.dialog)) {
      this.toast.success('Location added.');
      await this.load();
    }
  }

  protected edit(l: Location) {
    this.form.reset({ name: l.name, address: l.address ?? '', maxCapacity: l.maxCapacity });
    this.editingId.set(l.id);
  }

  protected async save(l: Location) {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    try {
      await firstValueFrom(
        this.http.patch(`/api/locations/${l.id}`, {
          name: v.name.trim(),
          address: v.address.trim() || null,
          maxCapacity: v.maxCapacity === null || (v.maxCapacity as unknown) === '' ? null : Number(v.maxCapacity),
        }),
      );
      this.editingId.set(null);
      this.toast.success('Location saved.');
      await this.load();
    } catch (e) {
      const err = apiError(e);
      if (applyServerErrors(this.form, err).length || !err.details.length) this.toast.error(err.message);
    }
  }

  protected async toggleArchive(l: Location) {
    try {
      await firstValueFrom(this.http.post(`/api/locations/${l.id}/${l.archived ? 'restore' : 'archive'}`, {}));
      this.toast.success(l.archived ? 'Location restored.' : 'Location archived. Existing events keep it.');
      await this.load();
    } catch (e) {
      this.toast.error(e);
    }
  }
}
