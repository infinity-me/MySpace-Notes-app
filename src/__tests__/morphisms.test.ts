import { buildThemeTokens } from '../theme/morphisms';
import { DEFAULT_APP_SETTINGS } from '../db/settingsRepo';
import { MORPHISM_METADATA } from '../theme/tokens';
import { MorphismStyle } from '../types/models';

describe('Morphism Theme Engine', () => {
  const styles = Object.keys(MORPHISM_METADATA) as MorphismStyle[];

  test('all 8 UI morphism styles compile cleanly in light & dark modes', () => {
    expect(styles.length).toBe(8);

    for (const style of styles) {
      const lightTokens = buildThemeTokens(DEFAULT_APP_SETTINGS, false, 'light', style);
      const darkTokens = buildThemeTokens(DEFAULT_APP_SETTINGS, true, 'dark', style);

      expect(lightTokens.morphism).toBe(style);
      expect(lightTokens.text).toBeTruthy();
      expect(lightTokens.accent).toBeTruthy();
      expect(lightTokens.cardToken.backgroundColor).toBeTruthy();

      expect(darkTokens.isDark).toBe(true);
      expect(darkTokens.text).toBeTruthy();
      expect(darkTokens.cardToken.backgroundColor).toBeTruthy();
    }
  });

  test('glassmorphism and frosted_glass enable blur while minimal_flat disables blur', () => {
    const flat = buildThemeTokens(DEFAULT_APP_SETTINGS, false, 'light', 'minimal_flat');
    const glass = buildThemeTokens(DEFAULT_APP_SETTINGS, false, 'light', 'glassmorphism');
    const frost = buildThemeTokens(DEFAULT_APP_SETTINGS, false, 'light', 'frosted_glass');

    expect(flat.cardToken.useBlur).toBe(false);
    expect(flat.cardToken.elevation).toBe(0);
    expect(glass.cardToken.useBlur).toBe(true);
    expect(frost.cardToken.useBlur).toBe(true);
  });
});
