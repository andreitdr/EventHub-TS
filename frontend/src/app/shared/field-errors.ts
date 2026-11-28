import { Component, computed, effect, input, signal } from '@angular/core';
import type { AbstractControl, ValidationErrors } from '@angular/forms';

/** Turns a control's errors into one human-readable message. Custom validators return their message as the value. */
export function errorMessage(errors: ValidationErrors | null, label = 'This field'): string | null {
  if (!errors) return null;
  if (typeof errors['server'] === 'string') return errors['server'];
  if (errors['required']) return `${label} is required.`;
  // Custom validators carry a specific message ("Main Hall holds at most 50 people."): prefer it to generic ones.
  for (const value of Object.values(errors)) if (typeof value === 'string') return value;
  if (errors['minlength']) return `${label} must be at least ${errors['minlength'].requiredLength} characters.`;
  if (errors['maxlength']) return `${label} must be at most ${errors['maxlength'].requiredLength} characters.`;
  if (errors['min'] !== undefined && errors['min'].min !== undefined) return `${label} must be at least ${errors['min'].min}.`;
  if (errors['max'] !== undefined && errors['max'].max !== undefined) return `${label} must be at most ${errors['max'].max}.`;
  if (errors['email']) return 'Enter a valid email address.';
  if (errors['pattern']) return `${label} has an invalid format.`;
  return `${label} is not valid.`;
}

/**
 * Shows the current error of a control. Put it inside <mat-error>. It listens to the control's events, so it
 * stays right in a zoneless app, including after async and server-side errors.
 */
@Component({
  selector: 'app-field-errors',
  template: `{{ message() }}`,
})
export class FieldErrors {
  readonly control = input.required<AbstractControl>();
  readonly label = input('This field');

  private readonly tick = signal(0);
  readonly message = computed(() => {
    this.tick();
    return errorMessage(this.control().errors, this.label());
  });

  constructor() {
    effect((onCleanup) => {
      const sub = this.control().events.subscribe(() => this.tick.update((n) => n + 1));
      onCleanup(() => sub.unsubscribe());
    });
  }
}
