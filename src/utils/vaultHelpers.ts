import { VaultCategory } from '../types/models';

export function deriveAutoCredentialTitle(input: {
  title?: string;
  url?: string;
  username?: string;
  category?: VaultCategory;
}): string {
  const manual = input.title?.trim();
  if (manual) return manual;

  const rawUrl = input.url?.trim() ?? '';
  if (rawUrl) {
    const cleanHost = rawUrl
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .split('?')[0]
      .trim();
    if (cleanHost) {
      const base = cleanHost.split('.')[0];
      if (base && base.length > 1) {
        return base.charAt(0).toUpperCase() + base.slice(1);
      }
      return cleanHost;
    }
  }

  const user = input.username?.trim();
  if (user) return user;

  return 'New Credential';
}

export function validateCredentialInput(input: {
  username?: string;
  password?: string;
}): { valid: boolean; error?: string } {
  const user = input.username?.trim() ?? '';
  const pass = input.password?.trim() ?? '';
  if (!user) {
    return { valid: false, error: 'Please enter a username or email.' };
  }
  if (!pass) {
    return { valid: false, error: 'Please enter a password.' };
  }
  return { valid: true };
}
