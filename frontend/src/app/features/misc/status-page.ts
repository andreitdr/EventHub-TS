import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink, MatButtonModule, MatIconModule],
  template: `
    <div class="empty-state">
      <mat-icon aria-hidden="true">travel_explore</mat-icon>
      <h1>Page not found</h1>
      <p>The page you were looking for doesn't exist.</p>
      <a matButton="filled" routerLink="/events">Go to events</a>
    </div>
  `,
})
export class NotFoundPage {}

@Component({
  selector: 'app-forbidden-page',
  imports: [RouterLink, MatButtonModule, MatIconModule],
  template: `
    <div class="empty-state">
      <mat-icon aria-hidden="true">lock</mat-icon>
      <h1>Not allowed</h1>
      <p>Your account doesn't have access to this page. Ask an administrator if you need it.</p>
      <a matButton="filled" routerLink="/events">Go to events</a>
    </div>
  `,
})
export class ForbiddenPage {}
