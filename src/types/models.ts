export type NoteKind =
  | 'note'
  | 'journal'
  | 'memory'
  | 'story'
  | 'checklist'
  | 'audio'
  | 'document';

export type JournalPeriod = 'daily' | 'weekly' | 'monthly';

export type LayoutMode =
  | 'compact'
  | 'comfortable'
  | 'large'
  | 'grid'
  | 'masonry'
  | 'timeline'
  | 'custom';

export type PreviewMode =
  | 'title_preview'
  | 'title_only'
  | 'title_date'
  | 'title_image'
  | 'full_preview'
  | 'no_preview'
  | 'custom';

export type SortOrder =
  | 'updated_desc'
  | 'created_desc'
  | 'created_asc'
  | 'alpha_asc'
  | 'alpha_desc'
  | 'custom_order'
  | 'pinned_first'
  | 'color'
  | 'category';

export type MorphismStyle =
  | 'minimal_flat'
  | 'glassmorphism'
  | 'neumorphism'
  | 'claymorphism'
  | 'soft_material'
  | 'skeuomorphic'
  | 'frosted_glass'
  | 'premium_dark';

export type ThemeMode = 'light' | 'dark' | 'system';

export type PrimaryTabId =
  | 'Home'
  | 'Notes'
  | 'Calendar'
  | 'Vault'
  | 'Settings'
  | 'Journal'
  | 'Checklists'
  | 'Stickies';

export type HomeSectionId =
  | 'quick_shortcuts'
  | 'pinned_notes'
  | 'recent_notes'
  | 'favourites'
  | 'sticky_preview'
  | 'upcoming_events'
  | 'daily_journal'
  | 'recent_sections';

export type RichBlockType =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'numbered'
  | 'checklist'
  | 'quote'
  | 'code'
  | 'divider'
  | 'callout';

export type TextAlign = 'left' | 'center' | 'right' | 'justify';

export type FontFamilyKey = 'system' | 'serif' | 'mono' | 'rounded';

export interface InlineStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  highlightColor?: string;
  textColor?: string;
  bgColor?: string;
  fontSize?: number;
  fontFamily?: FontFamilyKey;
  linkUrl?: string;
}

export interface InlineSpan {
  text: string;
  style?: InlineStyle;
}

export interface RichBlock {
  id: string;
  type: RichBlockType;
  spans: InlineSpan[];
  checked?: boolean;
  indent?: number;
  align?: TextAlign;
  paragraphSpacing?: number;
  language?: string;
}

export interface StoryChapter {
  id: string;
  title: string;
  blocks: RichBlock[];
}

export interface RichDocument {
  version: 1;
  blocks: RichBlock[];
  chapters?: StoryChapter[];
  activeChapterId?: string;
}

export type NoteBackgroundType =
  | 'default'
  | 'solid'
  | 'gradient'
  | 'wallpaper'
  | 'texture'
  | 'image';

export interface NoteAppearance {
  backgroundType: NoteBackgroundType;
  backgroundColor?: string;
  gradientId?: string;
  wallpaperId?: string;
  textureId?: string;
  imageUri?: string;
  textColor?: string;
  fontFamily?: FontFamilyKey;
  fontSize?: number;
  cardStyle?: MorphismStyle | 'inherit';
  cornerRadius?: number;
  themePresetId?: string;
}

export interface Tag {
  id: string;
  name: string;
  colorHex: string;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  colorHex: string;
  isDefault: boolean;
  sortOrder: number;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  colorHex: string;
  icon: string;
  isPrivate: boolean;
  isArchived?: boolean;
  isHidden?: boolean;
  isFavourite?: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface Collection {
  id: string;
  name: string;
  description: string;
  colorHex: string;
  icon: string;
  createdAt: number;
}

export interface SmartCollectionFilter {
  kinds?: NoteKind[];
  categoryIds?: string[];
  tagIds?: string[];
  favouriteOnly?: boolean;
  pinnedOnly?: boolean;
  hasAttachments?: boolean;
  hasAudio?: boolean;
  hasPdf?: boolean;
  dateDaysBack?: number;
}

export interface SmartCollection {
  id: string;
  name: string;
  icon: string;
  colorHex: string;
  filter: SmartCollectionFilter;
  createdAt: number;
}

export type AttachmentType = 'image' | 'pdf' | 'document' | 'audio';

export interface AttachmentItem {
  id: string;
  noteId: string;
  type: AttachmentType;
  uri: string;
  thumbnailUri?: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
  caption?: string;
  durationMs?: number;
  waveform?: number[];
  transcript?: string;
  sortOrder: number;
  createdAt: number;
}

export interface LinkPreviewItem {
  id: string;
  noteId: string;
  url: string;
  title: string;
  description?: string;
  imageUrl?: string;
  domain: string;
  createdAt: number;
}

export type MoodType =
  | 'calm'
  | 'joyful'
  | 'grateful'
  | 'reflective'
  | 'focused'
  | 'inspired'
  | 'tired'
  | 'anxious';

export interface NoteListItem {
  id: string;
  title: string;
  excerpt: string;
  kind: NoteKind;
  folderId: string | null;
  categoryId: string | null;
  colorHex: string | null;
  isPinned: boolean;
  isFavourite: boolean;
  isArchived: boolean;
  isLocked: boolean;
  isHidden: boolean;
  isDeleted: boolean;
  deletedAt: number | null;
  previewOverride: PreviewMode | null;
  layoutOverride: LayoutMode | null;
  appearance: NoteAppearance;
  mood: MoodType | null;
  eventDate: string | null;
  locationName: string | null;
  memoryType: string | null;
  journalPeriod: JournalPeriod | null;
  checklistDone: number;
  checklistTotal: number;
  attachmentCount: number;
  coverThumbnailUri: string | null;
  hasAudio: boolean;
  hasPdf: boolean;
  hasLinks: boolean;
  isShared: boolean;
  wordCount: number;
  isSample: boolean;
  sortOrder: number;
  reminderAt?: number | null;
  notificationId?: string | null;
  tags: Tag[];
  createdAt: number;
  updatedAt: number;
}

export interface NoteRecord extends NoteListItem {
  document: RichDocument;
  encryptedPayload?: string | null;
  attachments: AttachmentItem[];
  links: LinkPreviewItem[];
  gratitudeItems: string[];
  goalText: string;
  habitNotes: string;
  promptUsed: string;
}

export type SmartViewKey =
  | 'all'
  | 'recent_created'
  | 'recent_modified'
  | 'pinned'
  | 'favourites'
  | 'archived'
  | 'locked'
  | 'hidden'
  | 'trash'
  | 'attachments'
  | 'audio'
  | 'pdf'
  | 'shared'
  | 'no_folder'
  | 'memories'
  | 'stories'
  | 'journal';

export interface NotesQueryOptions {
  smartView?: SmartViewKey;
  folderId?: string | null;
  rootOnly?: boolean;
  collectionId?: string | null;
  categoryId?: string | null;
  tagId?: string | null;
  colorHex?: string | null;
  eventDate?: string | null;
  kind?: NoteKind | null;
  sortBy?: SortOrder;
  search?: string;
  includeHidden?: boolean;
  limit?: number;
  offset?: number;
  smartFilter?: SmartCollectionFilter;
}

export type PriorityLevel = 'low' | 'medium' | 'high' | 'urgent';

export interface ChecklistItem {
  id: string;
  listId: string;
  section: string;
  text: string;
  description: string;
  completed: boolean;
  priority: PriorityLevel;
  colorHex: string | null;
  dueDate: string | null;
  reminderAt: number | null;
  notificationId?: string | null;
  sortOrder: number;
  createdAt: number;
}

export interface ChecklistList {
  id: string;
  title: string;
  categoryId: string | null;
  colorHex: string;
  sortMode: 'manual' | 'alpha' | 'completion';
  isPinned: boolean;
  linkedNoteId: string | null;
  isSample: boolean;
  items: ChecklistItem[];
  createdAt: number;
  updatedAt: number;
}

export type StickySize = 'small' | 'medium' | 'large';

export interface StickyChecklistRow {
  id: string;
  text: string;
  done: boolean;
}

export interface StickyNote {
  id: string;
  title: string;
  content: string;
  colorHex: string;
  bgStyle: 'matte' | 'lined' | 'gradient' | 'tinted';
  size: StickySize;
  isPinned: boolean;
  isChecklist: boolean;
  checklistRows: StickyChecklistRow[];
  isCollapsed: boolean;
  posX: number;
  posY: number;
  zIndex: number;
  isSample: boolean;
  createdAt: number;
  updatedAt: number;
}

export type RecurrenceRule = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  dateISO: string; // YYYY-MM-DD
  timeStart: string | null; // HH:mm
  timeEnd: string | null;
  colorHex: string;
  categoryId: string | null;
  recurrence: RecurrenceRule;
  reminderMinutesBefore: number | null;
  notificationId: string | null;
  reminderOffsets?: number[];
  notificationIds?: string[];
  linkedNoteId: string | null;
  attachmentUri: string | null;
  isImportant: boolean;
  isSample: boolean;
  createdAt: number;
  updatedAt: number;
}

export type VaultCategory =
  | 'websites'
  | 'apps'
  | 'email'
  | 'wifi'
  | 'pins'
  | 'ids'
  | 'memberships'
  | 'recovery'
  | 'secure_notes'
  | 'custom';

export interface VaultCustomField {
  id: string;
  label: string;
  value: string;
  isSecret: boolean;
}

export interface VaultEntryPayload {
  username: string;
  password: string;
  url: string;
  appPackage?: string;
  appName?: string;
  pinCode: string;
  recoveryInfo: string;
  notes: string;
  customFields: VaultCustomField[];
}

export interface VaultEntry extends VaultEntryPayload {
  id: string;
  title: string;
  category: VaultCategory;
  iconName: string;
  colorHex: string;
  isFavourite: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface GratitudeEntry {
  id: string;
  content: string;
  dateISO: string; // YYYY-MM-DD
  mood: MoodType | null;
  category: string;
  noteId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface BirthdayRecord {
  id: string;
  personName: string;
  birthDateISO: string; // YYYY-MM-DD (or 0000-MM-DD when year omitted)
  relationship: string;
  photoUri: string | null;
  note: string;
  reminderOffsets: number[]; // minutes before day: 0 (same day), 1440 (1d), 10080 (1w)
  notificationIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface NotificationCategoryPrefs {
  calendar: boolean;
  notes: boolean;
  checklists: boolean;
  journal: boolean;
  custom: boolean;
  birthdays?: boolean;
}

export type CalendarViewMode = 'monthly' | 'weekly' | 'daily' | 'agenda' | 'timeline';
export type CalendarCellDesign = 'dots' | 'pills' | 'badges' | 'minimal';

export type WidgetKind =
  | 'quick_add'
  | 'pinned_note'
  | 'daily_journal'
  | 'sticky_notes'
  | 'checklist'
  | 'calendar'
  | 'calendar_events'
  | 'quick_memory';

export interface WidgetConfig {
  id: string;
  kind: WidgetKind;
  title: string;
  size: 'small' | 'medium' | 'large';
  backgroundColor: string;
  theme: 'light' | 'dark' | 'auto';
  transparency: number; // 0..100
  cornerStyle: 'rounded' | 'pill' | 'sharp';
  showPreview: boolean;
  textSize: 'sm' | 'md' | 'lg';
  boundItemId: string | null;
}

export interface AppSettings {
  userName: string;
  profileAvatarUri: string | null;
  themeMode: ThemeMode;
  morphismStyle: MorphismStyle;
  accentId: string;
  customAccentHex: string | null;
  fontFamily: FontFamilyKey;
  textScale: number; // 0.85 .. 1.3
  cornerRadius: number; // 8 .. 28
  cardDensity: 'compact' | 'balanced' | 'airy';
  transparencyLevel: number; // 0.4 .. 1.0
  shadowIntensity: number; // 0 .. 1.5
  notesLayout: LayoutMode;
  notesPreviewMode: PreviewMode;
  notesColumns: 1 | 2 | 3;
  notesCardSize: 'sm' | 'md' | 'lg';
  notesCardSpacing: number;
  showThumbnails: boolean;
  showMetadata: boolean;
  notesSortBy: SortOrder;
  primaryTabs: PrimaryTabId[];
  homeSectionsOrder: HomeSectionId[];
  hiddenHomeSections: HomeSectionId[];
  calendarWeekStart: 0 | 1 | 6; // 0=Sun, 1=Mon, 6=Sat
  calendarDefaultView: CalendarViewMode;
  calendarCellDesign: CalendarCellDesign;
  calendarDensity: 'compact' | 'comfortable';
  autoLockTimeoutSec: number; // 0=immediate on bg, 60, 300, 900
  relockOnBackground: boolean;
  privacyModeHideSwitcher: boolean;
  biometricEnabled: boolean;
  protectedNotificationPreviews: boolean;
  notificationPrefs?: NotificationCategoryPrefs;
  hapticsEnabled?: boolean;
  vaultBiometricPrompted?: boolean;
  recentVaultIds?: string[];
  googleDriveConnectedEmail?: string | null;
  googleDriveSafUri?: string | null;
  googleDriveSafName?: string | null;
  cloudSyncEnabled: boolean;
  cloudSyncMode?: 'off' | 'manual' | 'daily' | 'weekly';
  cloudSyncWifiOnly?: boolean;
  cloudSyncChargingOnly?: boolean;
  cloudSyncLastStatus?: 'idle' | 'syncing' | 'succeeded' | 'failed';
  cloudSyncLastError?: string | null;
  cloudSyncFailedItems?: string[];
  cloudSyncEndpoint: string;
  lastSyncedAt: number | null;
  autofillPromptDismissed?: boolean;
  birthdayDefaultReminders?: number[];
  sampleDataDismissed: boolean;
}

export interface UndoAction {
  id: string;
  label: string;
  undo: () => Promise<void>;
}
