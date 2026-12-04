import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom } from 'rxjs';
import { apiError, applyServerErrors } from '../../core/api-error';
import type { Location } from '../../core/models';
import { FieldErrors } from '../../shared/field-errors';
import { wholeNumber } from '../../shared/validators';
import { EventsApi } from '../events/events-api';

/** Adds a location to the shared list, from the event form or the locations page. */
@Component({
  selector: 'app-location-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, FieldErrors],
  template: `
    <h2 mat-dialog-title>New location</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content class="form-stack">
        @if (error()) { <div class="form-error" role="alert"><mat-icon>error</mat-icon><div>{{ error() }}</div></div> }
        <mat-form-field class="full">
          <mat-label>Name</mat-label>
          <input matInput formControlName="name" required cdkFocusInitial />
          <mat-hint>Unique, e.g. "Room 2.14" or "Main hall".</mat-hint>
          <mat-error><app-field-errors [control]="form.controls.name" label="Name" /></mat-error>
        </mat-form-field>
        <mat-form-field class="full">
          <mat-label>Address (optional)</mat-label>
          <input matInput formControlName="address" />
          <mat-error><app-field-errors [control]="form.controls.address" label="Address" /></mat-error>
        </mat-form-field>
        <mat-form-field class="full">
          <mat-label>Maximum people (optional)</mat-label>
          <input matInput type="number" min="1" step="1" formControlName="maxCapacity" />
          <mat-hint>Events here can't have a larger capacity.</mat-hint>
          <mat-error><app-field-errors [control]="form.controls.maxCapacity" label="Maximum" /></mat-error>
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button matButton type="button" mat-dialog-close>Cancel</button>
        <button matButton="filled" type="submit" [disabled]="busy()">Add location</button>
      </mat-dialog-actions>
    </form>
  `,
})
export class LocationDialog {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly api = inject(EventsApi);
  private readonly ref = inject(MatDialogRef<LocationDialog, Location>);
  protected readonly data = inject<unknown>(MAT_DIALOG_DATA, { optional: true });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(100)]],
    address: ['', Validators.maxLength(300)],
    maxCapacity: this.fb.control<number | null>(null, wholeNumber(1, 100_000, 'Maximum')),
  });

  static async open(dialog: MatDialog): Promise<Location | undefined> {
    return firstValueFrom(dialog.open<LocationDialog, unknown, Location>(LocationDialog, { width: '460px', maxWidth: '95vw' }).afterClosed());
  }

  protected async save() {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy.set(true);
    this.error.set(null);
    const v = this.form.getRawValue();
    try {
      const created = await this.api.createLocation({
        name: v.name.trim(),
        address: v.address.trim() || null,
        maxCapacity: v.maxCapacity === null || (v.maxCapacity as unknown) === '' ? null : Number(v.maxCapacity),
      });
      this.ref.close(created);
    } catch (e) {
      const err = apiError(e);
      if (applyServerErrors(this.form, err).length || !err.details.length) this.error.set(err.message);
    } finally {
      this.busy.set(false);
    }
  }
}
