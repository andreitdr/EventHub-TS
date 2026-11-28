import { COMMA, ENTER } from '@angular/cdk/keycodes';
import { Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { type MatChipInputEvent, MatChipsModule } from '@angular/material/chips';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, filter, map, merge, of, switchMap } from 'rxjs';
import { apiError, applyServerErrors } from '../../core/api-error';
import type { Category, EventItem, Location, UserSummary } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { confirmAction } from '../../shared/confirm-dialog';
import { FieldErrors } from '../../shared/field-errors';
import { formatRange } from '../../shared/format';
import { dateRange, fromLocalInput, futureDate, toLocalInput, wholeNumber } from '../../shared/validators';
import { EventsApi } from '../events/events-api';
import { LocationDialog } from './location-dialog';

const TAG_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,29}$/u;
const MAX_TAGS = 10;
const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const COVER_MAX = 5 * 1024 * 1024;

/** Create and edit an event. Every rule is checked here for quick feedback and again by the API. */
@Component({
  selector: 'app-event-form-page',
  imports: [
    ReactiveFormsModule,
    FormsModule,
    RouterLink,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatChipsModule,
    MatAutocompleteModule,
    MatProgressBarModule,
    FieldErrors,
  ],
  templateUrl: './event-form-page.html',
  styles: `
    form { max-width: 820px; }
    .section { margin-bottom: 24px; }
    .section h2 { font: var(--mat-sys-title-medium); margin: 0 0 12px; }
    .conflict { margin-top: -8px; }
    .cover-preview { width: 100%; max-width: 480px; aspect-ratio: 16 / 7; object-fit: cover; border-radius: var(--mat-sys-corner-large); background: var(--mat-sys-surface-container-high); display: block; margin-bottom: 12px; }
    .actions { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 8px; }
    .location-row { display: flex; gap: 8px; align-items: flex-start; }
    .location-row mat-form-field { flex: 1; }
    .location-row button { margin-top: 8px; }
  `,
})
export class EventFormPage {
  /** Present when editing. */
  readonly id = input<string>();

  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly api = inject(EventsApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly separators = [ENTER, COMMA] as const;
  protected readonly locations = signal<Location[]>([]);
  protected readonly categories = signal<Category[]>([]);
  protected readonly tags = signal<string[]>([]);
  protected readonly tagError = signal<string | null>(null);
  protected readonly existing = signal<EventItem | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly conflict = signal<string | null>(null);
  protected readonly coverFile = signal<File | null>(null);
  protected readonly coverPreview = signal<string | null>(null);
  protected readonly coverError = signal<string | null>(null);
  protected readonly transferQuery = signal('');
  protected readonly organizers = signal<Array<UserSummary & { role: string }>>([]);
  protected readonly transferTo = signal<(UserSummary & { role: string }) | null>(null);

  protected readonly editing = computed(() => !!this.id());
  protected readonly locked = computed(() => {
    const e = this.existing();
    return !!e && !e.viewer.canEdit;
  });

  protected readonly form = this.fb.group(
    {
      title: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(120)]],
      description: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(5000)]],
      startsAt: ['', [Validators.required, futureDate]],
      endsAt: ['', Validators.required],
      locationId: ['', Validators.required],
      categoryId: this.fb.control<string>(''),
      capacity: this.fb.control<number | null>(20, [Validators.required, wholeNumber(1, 100_000, 'Capacity')]),
    },
    { validators: [dateRange('startsAt', 'endsAt')] },
  );

  protected readonly selectedLocation = computed(() => this.locations().find((l) => l.id === this.locationIdValue()) ?? null);
  private readonly locationIdValue = signal('');

  constructor() {
    const c = this.form.controls;
    c.locationId.valueChanges.pipe(takeUntilDestroyed()).subscribe((v) => {
      this.locationIdValue.set(v);
      c.capacity.updateValueAndValidity();
    });
    c.capacity.addValidators((ctl) => {
      const max = this.selectedLocation()?.maxCapacity;
      const n = Number(ctl.value);
      return max && Number.isFinite(n) && n > max ? { locationMax: `${this.selectedLocation()?.name} holds at most ${max} people.` } : null;
    });
    c.startsAt.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => c.endsAt.updateValueAndValidity({ emitEvent: false }));

    // Ask the API whether the room is free while the organizer types.
    merge(c.locationId.valueChanges, c.startsAt.valueChanges, c.endsAt.valueChanges)
      .pipe(
        debounceTime(400),
        map(() => ({ locationId: c.locationId.value, start: fromLocalInput(c.startsAt.value), end: fromLocalInput(c.endsAt.value) })),
        filter((v) => !!v.locationId && !!v.start && !!v.end && v.end > v.start),
        switchMap((v) =>
          this.api.availability(v.locationId, v.start!.toISOString(), v.end!.toISOString(), this.id()).pipe(catchError(() => of(null))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.conflict.set(
          res && !res.available && res.conflict
            ? `This location is already booked ${formatRange(res.conflict.startsAt, res.conflict.endsAt)} by "${res.conflict.title}". Choose another time or place.`
            : null,
        );
      });
  }

  async ngOnInit() {
    try {
      const [locations, categories] = await Promise.all([this.api.locations(), this.api.categories()]);
      this.locations.set(locations);
      this.categories.set(categories);
      const id = this.id();
      if (id) {
        const e = await this.api.get(id);
        this.existing.set(e);
        // An archived location stays selectable for the event that already uses it.
        if (!locations.some((l) => l.id === e.location.id)) {
          this.locations.update((l) => [...l, { ...e.location, maxCapacity: null, archived: true }]);
        }
        this.form.setValue({
          title: e.title,
          description: e.description,
          startsAt: toLocalInput(e.startsAt),
          endsAt: toLocalInput(e.endsAt),
          locationId: e.location.id,
          categoryId: e.category?.id ?? '',
          capacity: e.capacity,
        });
        this.tags.set(e.tags);
        this.coverPreview.set(e.coverUrl);
        if (!e.viewer.canEdit) this.form.disable();
      }
    } catch (e) {
      this.formError.set(apiError(e).message);
    } finally {
      this.loading.set(false);
    }
  }

  /** Accepts one tag or several separated by commas (pasted lists work too). */
  protected addTag(event: MatChipInputEvent) {
    const values = (event.value ?? '')
      .split(',')
      .map((v) => v.trim().toLowerCase().replace(/\s+/g, ' '))
      .filter(Boolean);
    event.chipInput.clear();
    this.tagError.set(null);
    for (const value of values) {
      if (!TAG_PATTERN.test(value)) {
        this.tagError.set(`"${value}" isn't a valid tag: use 1–30 letters, digits, spaces or dashes.`);
        continue;
      }
      if (this.tags().includes(value)) continue;
      if (this.tags().length >= MAX_TAGS) {
        this.tagError.set(`Use at most ${MAX_TAGS} tags.`);
        break;
      }
      this.tags.update((t) => [...t, value]);
    }
  }

  protected removeTag(tag: string) {
    this.tags.update((t) => t.filter((x) => x !== tag));
  }

  protected async newLocation() {
    const created = await LocationDialog.open(this.dialog);
    if (!created) return;
    this.locations.update((l) => [...l, created].sort((a, b) => a.name.localeCompare(b.name)));
    this.form.controls.locationId.setValue(created.id);
  }

  protected chooseCover(input: HTMLInputElement) {
    const file = input.files?.[0] ?? null;
    input.value = '';
    this.coverError.set(null);
    if (!file) return;
    if (!COVER_TYPES.includes(file.type)) return this.coverError.set('Choose a JPEG, PNG or WebP image.');
    if (file.size > COVER_MAX) return this.coverError.set('The image must be 5 MB or smaller.');
    this.coverFile.set(file);
    this.coverPreview.set(URL.createObjectURL(file));
  }

  protected async removeCover() {
    const id = this.id();
    this.coverFile.set(null);
    if (id && this.existing()?.coverUrl) {
      try {
        await this.api.removeCover(id);
        this.existing.update((e) => (e ? { ...e, coverUrl: null } : e));
      } catch (e) {
        return this.toast.error(e);
      }
    }
    this.coverPreview.set(null);
  }

  protected async submit() {
    this.formError.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid || this.conflict()) {
      if (this.conflict()) this.formError.set(this.conflict());
      return;
    }
    this.busy.set(true);
    const v = this.form.getRawValue();
    const body = {
      title: v.title.trim(),
      description: v.description.trim(),
      startsAt: fromLocalInput(v.startsAt)!.toISOString(),
      endsAt: fromLocalInput(v.endsAt)!.toISOString(),
      locationId: v.locationId,
      categoryId: v.categoryId || null,
      capacity: Number(v.capacity),
      tags: this.tags(),
    };
    try {
      const id = this.id();
      const saved = id ? await this.api.update(id, body) : await this.api.create(body);
      const file = this.coverFile();
      if (file) {
        try {
          await this.api.uploadCover(saved.id, file);
        } catch (e) {
          this.toast.error(`The event was saved, but the cover image failed: ${apiError(e).message}`);
        }
      }
      this.toast.success(id ? 'Changes saved. Registered people were told about any change of time or place.' : 'Your event was created.');
      await this.router.navigate(['/events', saved.id]);
    } catch (e) {
      const err = apiError(e);
      const rest = applyServerErrors(this.form, err);
      if (rest.length || !err.details.length || err.code === 'LOCATION_OVERLAP') this.formError.set(err.message);
    } finally {
      this.busy.set(false);
    }
  }

  protected async searchOrganizers(q: string) {
    this.transferQuery.set(q);
    this.transferTo.set(null);
    try {
      const me = this.existing()?.owner.id;
      this.organizers.set((await this.api.organizers(q)).filter((o) => o.id !== me));
    } catch {
      this.organizers.set([]);
    }
  }

  protected async transfer() {
    const target = this.transferTo();
    const e = this.existing();
    if (!target || !e) return;
    const ok = await confirmAction(this.dialog, {
      title: `Hand "${e.title}" over to ${target.username}?`,
      message: `${target.username} becomes the organizer and can edit it. You will no longer be able to edit it.`,
      confirm: 'Transfer event',
    });
    if (!ok) return;
    try {
      await this.api.transfer(e.id, target.id);
      this.toast.success(`${target.username} is now the organizer.`);
      await this.router.navigate(['/events', e.id]);
    } catch (err) {
      this.toast.error(err);
    }
  }

  protected readonly minStart = toLocalInput(new Date());
  protected readonly displayOrganizer = (o: UserSummary | null) => o?.username ?? '';
}
