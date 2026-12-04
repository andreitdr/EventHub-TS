/** Resolved when the database step is done, so main.ts can replace the setup-mode app with the full app. */
export class SetupCompletion {
  private resolveFn!: () => void;
  readonly done = new Promise<void>((resolve) => (this.resolveFn = resolve));

  resolve(): void {
    this.resolveFn();
  }
}
