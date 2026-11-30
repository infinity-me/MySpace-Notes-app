export type AppErrorCategory =
  | 'storage'
  | 'database'
  | 'permission'
  | 'recording'
  | 'attachment'
  | 'security'
  | 'biometric'
  | 'network'
  | 'backup'
  | 'notification'
  | 'validation'
  | 'unknown';

export interface FriendlyError {
  title: string;
  message: string;
  category: AppErrorCategory;
  retryable: boolean;
  cancelled?: boolean;
}

export class AppUserError extends Error {
  readonly title: string;
  readonly category: AppErrorCategory;
  readonly retryable: boolean;

  constructor(
    message: string,
    options?: {
      title?: string;
      category?: AppErrorCategory;
      retryable?: boolean;
    },
  ) {
    super(message);
    this.name = 'AppUserError';
    this.title = options?.title ?? 'Something Went Wrong';
    this.category = options?.category ?? 'unknown';
    this.retryable = options?.retryable ?? false;
  }
}

function extractRawMessage(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message || err.name;
  if (typeof err === 'object' && 'message' in err) {
    return String((err as { message?: unknown }).message ?? '');
  }
  return String(err);
}

/**
 * Translates low-level SQLite, filesystem, permission, crypto, or network errors
 * into clear, non-technical user-facing copy. Never exposes SQL codes or stack traces.
 */
export function mapAppError(err: unknown, context?: string): FriendlyError {
  if (err instanceof AppUserError) {
    return {
      title: err.title,
      message: err.message,
      category: err.category,
      retryable: err.retryable,
    };
  }

  const raw = extractRawMessage(err).trim();
  const lower = raw.toLowerCase();

  // Cancellations (biometric / picker / OAuth)
  if (
    lower.includes('user_cancel') ||
    lower.includes('system_cancel') ||
    lower.includes('dismiss') ||
    lower === 'cancel' ||
    lower === 'cancelled'
  ) {
    return {
      title: 'Action Cancelled',
      message: 'Verification was cancelled. You can use your PIN anytime.',
      category: 'biometric',
      retryable: false,
      cancelled: true,
    };
  }

  // Biometrics / Android BiometricPrompt
  if (
    lower.includes('not_enrolled') ||
    lower.includes('no biometrics enrolled') ||
    lower.includes('biometric') ||
    lower.includes('fingerprint')
  ) {
    if (lower.includes('lockout')) {
      return {
        title: 'Biometrics Temporarily Locked',
        message: 'Too many biometric attempts. Unlock using your MySpace PIN instead.',
        category: 'biometric',
        retryable: false,
      };
    }
    if (lower.includes('not_enrolled') || lower.includes('no biometrics')) {
      return {
        title: 'No Biometrics Enrolled',
        message: 'Add a fingerprint or face unlock in your device Settings to enable biometric unlock.',
        category: 'biometric',
        retryable: false,
      };
    }
    if (lower.includes('not_available') || lower.includes('unavailable')) {
      return {
        title: 'Biometrics Unavailable',
        message: 'Biometric authentication is not available right now. Use your PIN instead.',
        category: 'biometric',
        retryable: false,
      };
    }
    return {
      title: 'Biometric Verification Failed',
      message: 'Could not verify your biometrics. Try again or enter your PIN.',
      category: 'biometric',
      retryable: true,
    };
  }

  // SQLite / database errors (never show error code numbers or SQL strings)
  if (
    lower.includes('foreign key') ||
    lower.includes('sqlite_constraint') ||
    lower.includes('constraint failed') ||
    lower.includes('error code 19')
  ) {
    return {
      title: 'Could Not Link Item',
      message: 'We could not finish saving this attachment to your note. Please tap Retry to save again.',
      category: 'database',
      retryable: true,
    };
  }

  if (
    lower.includes('sqlite_full') ||
    lower.includes('enospc') ||
    lower.includes('no space left') ||
    lower.includes('disk full')
  ) {
    return {
      title: 'Device Storage Full',
      message: 'Your phone is running low on storage space. Free up space and try again.',
      category: 'storage',
      retryable: true,
    };
  }

  if (lower.includes('sqlite_busy') || lower.includes('database is locked')) {
    return {
      title: 'Saving in Progress',
      message: 'MySpace is finishing a previous save. Please try again in a moment.',
      category: 'database',
      retryable: true,
    };
  }

  if (
    lower.includes('sqlite') ||
    lower.includes('no such table') ||
    lower.includes('no such column') ||
    lower.includes('syntax error')
  ) {
    return {
      title: 'Save Error',
      message: 'Unable to save this update locally. Please restart MySpace if this continues.',
      category: 'database',
      retryable: true,
    };
  }

  // Permissions (Mic / Camera / Photos / Notifications)
  if (lower.includes('microphone') || lower.includes('audio')) {
    if (lower.includes('permission') || lower.includes('denied')) {
      return {
        title: 'Microphone Permission Needed',
        message: 'Allow microphone access in Android Settings to record voice notes.',
        category: 'permission',
        retryable: true,
      };
    }
    return {
      title: 'Recording Issue',
      message: 'Could not save this voice recording. Please try recording again.',
      category: 'recording',
      retryable: true,
    };
  }

  if (lower.includes('permission') || lower.includes('not authorized')) {
    return {
      title: 'Permission Required',
      message: 'Please grant the requested permission in Settings to continue.',
      category: 'permission',
      retryable: true,
    };
  }

  // Passphrase / Vault / Encryption
  if (
    lower.includes('wrong passphrase') ||
    lower.includes('invalid passphrase') ||
    lower.includes('incorrect pin') ||
    lower.includes('authentication tag') ||
    lower.includes('decrypt')
  ) {
    return {
      title: 'Verification Failed',
      message: 'The passphrase or PIN is incorrect for this encrypted item.',
      category: 'security',
      retryable: false,
    };
  }

  // Backup / ZIP / Manifest
  if (
    lower.includes('checksum') ||
    lower.includes('manifest') ||
    lower.includes('invalid zip') ||
    lower.includes('corrupt backup')
  ) {
    return {
      title: 'Invalid Backup File',
      message: 'This backup archive is incomplete or uses an unrecognized format.',
      category: 'backup',
      retryable: false,
    };
  }

  // Google Drive / Network
  if (
    lower.includes('google_client_not_configured') ||
    lower.includes('oauth client')
  ) {
    return {
      title: 'Google Drive Setup Needed',
      message:
        'Google Drive sign-in is not set up in this build. You can still save private local backups anytime.',
      category: 'network',
      retryable: false,
    };
  }

  if (
    lower.includes('network') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('failed to fetch') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return {
      title: 'Connection Issue',
      message:
        lower.includes('401') || lower.includes('403')
          ? 'Your Google Drive session expired. Please reconnect your account.'
          : 'Could not reach Google Drive. Check your internet connection and retry.',
      category: 'network',
      retryable: true,
    };
  }

  // Contextual fallback
  const fallbackByContext: Record<string, { title: string; message: string; category: AppErrorCategory }> = {
    recording: {
      title: 'Recording Could Not Be Saved',
      message: 'Your voice note could not be saved right now. Please try again.',
      category: 'recording',
    },
    attachment: {
      title: 'Attachment Error',
      message: 'We could not attach that file to your note. Please try choosing it again.',
      category: 'attachment',
    },
    gratitude: {
      title: 'Gratitude Not Saved',
      message: 'We could not save your gratitude reflection. Please retry.',
      category: 'database',
    },
    calendar: {
      title: 'Calendar Error',
      message: 'Could not update your calendar event or reminder.',
      category: 'notification',
    },
    backup: {
      title: 'Backup Failed',
      message: 'Could not finish creating or restoring your backup archive.',
      category: 'backup',
    },
  };

  if (context && fallbackByContext[context]) {
    return {
      ...fallbackByContext[context],
      retryable: true,
    };
  }

  return {
    title: 'Action Could Not Complete',
    message: 'Something unexpected happened while saving. Please try again.',
    category: 'unknown',
    retryable: true,
  };
}

export function logSafeDevError(context: string, err: unknown): void {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    console.warn(`[MySpace:${context}]`, extractRawMessage(err));
  }
}
