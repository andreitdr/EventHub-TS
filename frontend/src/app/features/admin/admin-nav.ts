import { Component } from '@angular/core';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink, RouterLinkActive } from '@angular/router';

@Component({
  selector: 'app-admin-nav',
  imports: [MatTabsModule, RouterLink, RouterLinkActive],
  template: `
    <nav mat-tab-nav-bar [tabPanel]="panel" aria-label="Administration" style="margin-bottom: 24px">
      @for (l of links; track l.path) {
        <a mat-tab-link [routerLink]="l.path" routerLinkActive #rla="routerLinkActive" [active]="rla.isActive">{{ l.label }}</a>
      }
    </nav>
    <mat-tab-nav-panel #panel><ng-content /></mat-tab-nav-panel>
  `,
})
export class AdminNav {
  protected readonly links = [
    { path: '/admin/users', label: 'Users' },
    { path: '/admin/categories', label: 'Categories' },
    { path: '/admin/themes', label: 'Themes' },
    { path: '/admin/audit-log', label: 'Audit log' },
  ];
}
