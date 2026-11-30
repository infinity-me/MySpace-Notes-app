import { NoteKind, SmartViewKey } from './models';

export type RootStackParamList = {
  MainTabs: undefined;
  NoteEditor: {
    noteId?: string;
    initialKind?: NoteKind;
    initialDateISO?: string;
    folderId?: string | null;
    categoryId?: string | null;
    openAudioRecorder?: boolean;
    openAttachmentPicker?: boolean;
  };
  Search: {
    initialQuery?: string;
  };
  Checklists: {
    listId?: string;
  };
  StickyNotes: undefined;
  JournalMemories: {
    initialTab?: 'journal' | 'memories' | 'stories' | 'gratitude';
  };
  Gratitude: {
    dateISO?: string;
  } | undefined;
  WidgetStudio: undefined;
  Birthdays: {
    birthdayId?: string;
    openComposer?: boolean;
  } | undefined;
  NotesFilterView: {
    title: string;
    smartView?: SmartViewKey;
    folderId?: string;
    categoryId?: string;
    tagId?: string;
  };
};

export type MainTabParamList = {
  Home: undefined;
  Notes: undefined;
  Calendar: {
    dateISO?: string;
    eventId?: string;
  } | undefined;
  Vault: undefined;
  Settings: undefined;
  Journal: undefined;
  Checklists: undefined;
  Stickies: undefined;
};
