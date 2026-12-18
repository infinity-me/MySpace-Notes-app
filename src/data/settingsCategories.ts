export type SettingsCategoryKey =
  | 'profile'
  | 'appearance'
  | 'personalise'
  | 'notes_editor'
  | 'organisation'
  | 'calendar'
  | 'audio_voice'
  | 'widgets'
  | 'security'
  | 'backup'
  | 'sync'
  | 'storage'
  | 'accessibility'
  | 'advanced'
  | 'about';

export interface SettingsCategoryMeta {
  key: SettingsCategoryKey;
  title: string;
  subtitle: string;
  keywords: string[];
  directRoute?: 'Studio' | 'WidgetStudio' | 'SyncCentre';
}

export const SETTINGS_CATEGORIES: SettingsCategoryMeta[] = [
  {
    key: 'profile',
    title: 'Profile & Account',
    subtitle: 'Display name and profile photograph',
    keywords: ['profile', 'name', 'avatar', 'photo', 'user'],
  },
  {
    key: 'appearance',
    title: 'Appearance & Themes',
    subtitle: 'Colour mode, morph styles, accents, fonts',
    keywords: ['theme', 'dark', 'light', 'accent', 'color', 'font', 'morphism', 'glass', 'style'],
  },
  {
    key: 'personalise',
    title: 'Personalise MySpace',
    subtitle: 'Open live MySpace Studio & home sections',
    keywords: ['studio', 'personalise', 'presets', 'home sections', 'reorder', 'customise'],
  },
  {
    key: 'notes_editor',
    title: 'Notes & Editor',
    subtitle: 'Read/edit mode, sorting, link previews',
    keywords: ['read mode', 'edit mode', 'sort', 'thumbnails', 'links', 'urls', 'preview'],
  },
  {
    key: 'organisation',
    title: 'Organisation & Layout',
    subtitle: 'Navigation tabs, grid columns, card density',
    keywords: ['tabs', 'navigation', 'columns', 'spacing', 'corner radius', 'density'],
  },
  {
    key: 'calendar',
    title: 'Calendar & Reminders',
    subtitle: 'Compact view, week start, notification alerts',
    keywords: ['calendar', 'compact', 'expanded', 'week', 'reminders', 'notifications', 'birthdays'],
  },
  {
    key: 'audio_voice',
    title: 'Audio & Voice Typing',
    subtitle: 'Hindi/English dictation & offline voice preferences',
    keywords: ['voice', 'hindi', 'english', 'hinglish', 'devanagari', 'roman', 'speech', 'audio'],
  },
  {
    key: 'widgets',
    title: 'Widgets',
    subtitle: 'Customise Quick Capture & 12 home widgets',
    keywords: ['widgets', 'quick capture', 'sticky widget', 'pinned widget', 'checklist widget'],
  },
  {
    key: 'security',
    title: 'Privacy & Security',
    subtitle: 'PIN, biometrics, autofill & privacy screen lock',
    keywords: ['pin', 'fingerprint', 'face', 'biometric', 'autofill', 'lock', 'timeout', 'vault', 'privacy'],
  },
  {
    key: 'backup',
    title: 'Backup & Restore',
    subtitle: 'Encrypted ZIP archives & Google Drive backup',
    keywords: ['backup', 'restore', 'zip', 'export', 'import', 'passphrase', 'google drive'],
  },
  {
    key: 'sync',
    title: 'Sync & Connected Devices',
    subtitle: 'Multi-device QR pairing, Wi-Fi & Drive sync',
    keywords: ['sync', 'qr', 'pair', 'desktop', 'wifi', 'drive', 'devices', 'schedule'],
  },
  {
    key: 'storage',
    title: 'Storage & Data',
    subtitle: 'Cached link thumbnails & local storage management',
    keywords: ['storage', 'cache', 'data', 'thumbnails', 'clear cache'],
  },
  {
    key: 'accessibility',
    title: 'Accessibility',
    subtitle: 'Text scaling, reduced motion & touch haptics',
    keywords: ['text size', 'scale', 'accessibility', 'reduced motion', 'haptics', 'vibration'],
  },
  {
    key: 'advanced',
    title: 'Advanced Settings',
    subtitle: 'Surface depth, transparency & diagnostics reset',
    keywords: ['transparency', 'shadow', 'advanced', 'diagnostics', 'reset'],
  },
  {
    key: 'about',
    title: 'About MySpace',
    subtitle: 'Version info & offline-first architecture',
    keywords: ['about', 'version', 'myspace'],
  },
];
