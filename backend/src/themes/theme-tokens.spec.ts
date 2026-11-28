import { contrastRatio, contrastWarnings, DARK_THEME, LIGHT_THEME, validateThemeTokens } from './theme-tokens.js';

describe('theme tokens', () => {
  it('accepts the built-in themes', () => {
    expect(validateThemeTokens(LIGHT_THEME)).toEqual([]);
    expect(validateThemeTokens(DARK_THEME)).toEqual([]);
  });

  it('rejects CSS injection in a colour value', () => {
    const bad = structuredClone(LIGHT_THEME) as unknown as { colors: Record<string, string> };
    bad.colors.primary = 'red; background: url(https://evil.example)';
    expect(validateThemeTokens(bad)).toContain('colors.primary must be a hex colour like #1a2b3c');
  });

  it('rejects unknown keys, missing colours, bad radius and font', () => {
    const errors = validateThemeTokens({ colors: { foo: '#000000' }, radius: 99, font: 'comic', extra: 1 });
    expect(errors).toEqual(
      expect.arrayContaining([
        'Unknown token group "extra"',
        'Unknown colour token "foo"',
        'colors.primary must be a hex colour like #1a2b3c',
        'radius must be a whole number from 0 to 28',
        'font must be one of: system, humanist, serif, mono',
      ]),
    );
  });

  it('rejects non-objects', () => {
    expect(validateThemeTokens(null)).toEqual(['tokens must be an object']);
    expect(validateThemeTokens([])).toEqual(['tokens must be an object']);
  });

  it('computes WCAG contrast', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('warns about unreadable pairs only', () => {
    expect(contrastWarnings(LIGHT_THEME.colors)).toEqual([]);
    const low = { ...LIGHT_THEME.colors, 'on-primary': '#6650a0' };
    expect(contrastWarnings(low)[0]).toMatch(/^on-primary on primary/);
  });
});
