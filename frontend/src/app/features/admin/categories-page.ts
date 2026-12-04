import { HttpClient } from '@angular/common/http';
import { Component, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, FormGroupDirective, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom } from 'rxjs';
import { apiError, applyServerErrors } from '../../core/api-error';
import type { Category } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { confirmAction } from '../../shared/confirm-dialog';
import { FieldErrors } from '../../shared/field-errors';
import { AdminNav } from './admin-nav';

@Component({
  selector: 'app-categories-page',
  imports: [ReactiveFormsModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, FieldErrors, AdminNav],
  template: `
    <header class="page-head"><div class="grow"><h1 class="page-title">Administration</h1><p class="muted">Categories help people filter events.</p></div></header>
    <app-admin-nav>
      <form [formGroup]="form" (ngSubmit)="add()" class="field-row toolbar" novalidate>
        <mat-form-field class="name">
          <mat-label>New category</mat-label>
          <input matInput formControlName="name" maxlength="40" required />
          <mat-hint>2–40 characters, e.g. "Music" or "Workshops".</mat-hint>
          <mat-error><app-field-errors [control]="form.controls.name" label="Name" /></mat-error>
        </mat-form-field>
        <button matButton="filled" type="submit" [disabled]="busy()"><mat-icon>add</mat-icon>Add category</button>
      </form>
      <div class="table-wrap card" style="padding: 0; max-width: 720px">
        <table class="data">
          <thead><tr><th scope="col">Name</th><th scope="col" class="num">Events</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
          <tbody>
            @for (c of categories(); track c.id) {
              <tr>
                <td>
                  @if (editing() === c.id) {
                    <input class="inline-input" [value]="c.name" (input)="renameText.set($any($event.target).value)" (keydown.enter)="save(c, renameText())" (keydown.escape)="editing.set(null)" aria-label="New name" />
                  } @else { {{ c.name }} }
                </td>
                <td class="num">{{ c.eventCount }}</td>
                <td class="num">
                  @if (editing() === c.id) {
                    <button matButton (click)="save(c, renameText())">Save</button>
                  } @else {
                    <button matIconButton (click)="editing.set(c.id); renameText.set(c.name)" [attr.aria-label]="'Rename ' + c.name"><mat-icon>edit</mat-icon></button>
                    <button matIconButton (click)="remove(c)" [attr.aria-label]="'Delete ' + c.name"><mat-icon>delete</mat-icon></button>
                  }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="3" class="muted">No categories yet.</td></tr>
            }
          </tbody>
        </table>
      </div>
    </app-admin-nav>
  `,
  styles: `.name { flex: 1 1 240px; max-width: 420px; }
  .inline-input { font: inherit; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--mat-sys-outline); background: var(--mat-sys-surface); color: inherit; }`,
})
export class CategoriesPage {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  /** Resets the "submitted" state too, so the cleared field doesn't show "Name is required." after adding. */
  private readonly formDir = viewChild.required(FormGroupDirective);
  protected readonly busy = signal(false);
  protected readonly categories = signal<Category[]>([]);
  protected readonly editing = signal<string | null>(null);
  protected readonly renameText = signal('');
  protected readonly form = inject(FormBuilder).nonNullable.group({ name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(40)]] });

  ngOnInit() {
    void this.load();
  }

  private async load() {
    try {
      this.categories.set(await firstValueFrom(this.http.get<Category[]>('/api/categories')));
    } catch (e) {
      this.toast.error(e);
    }
  }

  protected async add() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    try {
      const created = await firstValueFrom(this.http.post<Category>('/api/categories', { name: this.form.getRawValue().name.trim() }));
      this.formDir().resetForm({ name: '' });
      this.toast.success(`Category "${created.name}" added.`);
      await this.load();
    } catch (e) {
      const err = apiError(e);
      if (applyServerErrors(this.form, err).length || !err.details.length) this.toast.error(err.message);
    } finally {
      this.busy.set(false);
    }
  }

  protected async save(c: Category, name: string) {
    try {
      await firstValueFrom(this.http.patch(`/api/categories/${c.id}`, { name: name.trim() }));
      this.editing.set(null);
      await this.load();
    } catch (e) {
      this.toast.error(e);
    }
  }

  protected async remove(c: Category) {
    const ok = await confirmAction(this.dialog, { title: `Delete "${c.name}"?`, message: 'This cannot be undone.', confirm: 'Delete', danger: true });
    if (!ok) return;
    try {
      await firstValueFrom(this.http.delete(`/api/categories/${c.id}`));
      await this.load();
    } catch (e) {
      this.toast.error(e);
    }
  }
}
