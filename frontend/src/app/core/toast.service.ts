import { inject, Injectable } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { apiError } from './api-error';

/** Short confirmations and errors at the bottom of the screen. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly snack = inject(MatSnackBar);

  success(message: string) {
    this.snack.open(message, 'OK', { duration: 4000, panelClass: 'toast-success' });
  }

  error(errOrMessage: unknown) {
    const message = typeof errOrMessage === 'string' ? errOrMessage : apiError(errOrMessage).message;
    this.snack.open(message, 'Dismiss', { duration: 8000, panelClass: 'toast-error', politeness: 'assertive' });
  }

  info(message: string) {
    this.snack.open(message, 'OK', { duration: 6000 });
  }
}
