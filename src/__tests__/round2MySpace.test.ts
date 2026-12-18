jest.mock('expo-crypto', () => {
  const nodeCrypto = require('crypto');
  return {
    getRandomBytes: (len: number) => new Uint8Array(nodeCrypto.randomBytes(len)),
  };
});

jest.mock('expo-secure-store', () => {
  const map = new Map<string, string>();
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'when_unlocked',
    getItemAsync: async (k: string) => map.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => {
      map.set(k, v);
    },
    deleteItemAsync: async (k: string) => {
      map.delete(k);
    },
  };
});

jest.mock('expo-local-authentication', () => ({
  AuthenticationType: {
    FINGERPRINT: 1,
    FACIAL_RECOGNITION: 2,
    IRIS: 3,
  },
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
  supportedAuthenticationTypesAsync: jest.fn(async () => [1]),
  authenticateAsync: jest.fn(async () => ({ success: true })),
}));

jest.mock('expo-haptics', () => ({
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
  ImpactFeedbackStyle: { Light: 'light' },
  notificationAsync: jest.fn(async () => {}),
  impactAsync: jest.fn(async () => {}),
  selectionAsync: jest.fn(async () => {}),
}));

const scheduledMocks: Array<{ content: any; trigger: any }> = [];
const cancelledIds: string[] = [];

jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
  SchedulableTriggerInputTypes: {
    DAILY: 'daily',
    WEEKLY: 'weekly',
    MONTHLY: 'monthly',
    YEARLY: 'yearly',
    DATE: 'date',
  },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => {}),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  cancelScheduledNotificationAsync: jest.fn(async (id: string) => {
    cancelledIds.push(id);
  }),
  scheduleNotificationAsync: jest.fn(async (req: { content: any; trigger: any }) => {
    scheduledMocks.push(req);
    return `notif_${scheduledMocks.length}`;
  }),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
}));

jest.mock('../db/database', () => {
  const folders: any[] = [];
  const notes: any[] = [];
  const birthdays: any[] = [];

  const db = {
    withTransactionAsync: async (fn: () => Promise<void>) => fn(),
    getFirstAsync: async (sql: string, ...params: any[]) => {
      const s = sql.trim().toLowerCase();
      if (s.includes('select max(sort_order)')) {
        const max = folders.reduce((m, f) => Math.max(m, f.sort_order ?? 0), -1);
        return { max_order: folders.length ? max : null };
      }
      if (s.includes('from birthdays where id = ?')) {
        return birthdays.find((b) => b.id === params[0]) ?? null;
      }
      if (s.includes('as root') && s.includes('from notes')) {
        const active = notes.filter((n) => !n.is_deleted && !n.is_archived && !n.is_hidden);
        return {
          total: active.length,
          root: active.filter((n) => n.folder_id == null).length,
          pinned: active.filter((n) => n.is_pinned).length,
          favourites: active.filter((n) => n.is_favourite).length,
          archived: notes.filter((n) => !n.is_deleted && n.is_archived).length,
          hidden: notes.filter((n) => !n.is_deleted && n.is_hidden).length,
          locked: notes.filter((n) => !n.is_deleted && n.is_locked).length,
          trash: notes.filter((n) => n.is_deleted).length,
        };
      }
      return null;
    },
    getAllAsync: async (sql: string, ...params: any[]) => {
      const s = sql.trim().toLowerCase();
      if (s.includes('group by folder_id') && s.includes('from notes')) {
        const map = new Map<string, number>();
        for (const n of notes) {
          if (n.folder_id != null && !n.is_deleted && !n.is_archived && !n.is_hidden) {
            map.set(n.folder_id, (map.get(n.folder_id) ?? 0) + 1);
          }
        }
        return Array.from(map.entries()).map(([folder_id, cnt]) => ({ folder_id, cnt }));
      }
      if (s.includes('from notes n')) {
        let filtered = notes.filter((n) => !n.is_deleted && !n.is_archived && !n.is_hidden);
        if (s.includes('n.folder_id = ?')) {
          const targetFolderId = params[0];
          filtered = filtered.filter((n) => n.folder_id === targetFolderId);
        } else if (s.includes('n.folder_id is null')) {
          filtered = filtered.filter((n) => n.folder_id == null);
        }
        return filtered;
      }
      if (s.includes('from note_tags')) {
        return [];
      }
      if (s.startsWith('select * from folders')) {
        return [...folders].sort((a, b) => a.sort_order - b.sort_order);
      }
      if (s.includes('from birthdays')) {
        if (s.includes('like')) {
          const needle = String(params[0] ?? '').replace(/%/g, '').toLowerCase();
          return birthdays.filter(
            (b) =>
              b.person_name.toLowerCase().includes(needle) ||
              b.relationship.toLowerCase().includes(needle) ||
              b.note.toLowerCase().includes(needle),
          );
        }
        return [...birthdays];
      }
      return [];
    },
    runAsync: async (sql: string, ...params: any[]) => {
      const s = sql.trim().toLowerCase();
      if (s.startsWith('insert into folders')) {
        folders.push({
          id: params[0],
          name: params[1],
          parent_id: params[2],
          color_hex: params[3],
          icon: params[4],
          is_private: params[5],
          is_archived: params[6],
          is_hidden: params[7],
          is_favourite: params[8],
          sort_order: params[9],
          created_at: params[10],
          updated_at: params[11],
        });
        return;
      }
      if (s.startsWith('update folders set sort_order = ?')) {
        const target = folders.find((f) => f.id === params[2]);
        if (target) target.sort_order = params[0];
        return;
      }
      if (s.startsWith('update folders set parent_id = null where parent_id = ?')) {
        folders.forEach((f) => {
          if (f.parent_id === params[0]) f.parent_id = null;
        });
        return;
      }
      if (s.startsWith('update folders set ')) {
        const id = params[params.length - 1];
        const target = folders.find((f) => f.id === id);
        if (target) {
          const setClause = s.slice('update folders set '.length, s.indexOf(' where id = ?'));
          const cols = setClause.split(',').map((c) => c.trim().split(' = ')[0]);
          cols.forEach((col, i) => {
            target[col] = params[i];
          });
        }
        return;
      }
      if (s.startsWith('update notes set folder_id = ?')) {
        notes.forEach((n) => {
          if (n.folder_id === params[1]) n.folder_id = params[0];
        });
        return;
      }
      if (s.startsWith('delete from folders where id = ?')) {
        const idx = folders.findIndex((f) => f.id === params[0]);
        if (idx >= 0) folders.splice(idx, 1);
        return;
      }
      if (s.startsWith('insert or replace into birthdays')) {
        const existingIdx = birthdays.findIndex((b) => b.id === params[0]);
        const row = {
          id: params[0],
          person_name: params[1],
          birth_date_iso: params[2],
          relationship: params[3],
          photo_uri: params[4],
          note: params[5],
          reminder_offsets_json: params[6],
          notification_ids_json: params[7],
          created_at: params[8],
          updated_at: params[9],
        };
        if (existingIdx >= 0) birthdays[existingIdx] = row;
        else birthdays.push(row);
        return;
      }
      if (s.startsWith('update birthdays set notification_ids_json = ?')) {
        const row = birthdays.find((b) => b.id === params[1]);
        if (row) row.notification_ids_json = params[0];
        return;
      }
      if (s.startsWith('delete from birthdays where id = ?')) {
        const idx = birthdays.findIndex((b) => b.id === params[0]);
        if (idx >= 0) birthdays.splice(idx, 1);
      }
    },
    __seedNote: (noteId: string, folderId: string | null, title = 'Note') => {
      const now = Date.now();
      notes.push({
        id: noteId,
        folder_id: folderId,
        title,
        excerpt: '',
        kind: 'note',
        is_deleted: 0,
        is_archived: 0,
        is_hidden: 0,
        is_pinned: 0,
        is_favourite: 0,
        is_locked: 0,
        attachment_count: 0,
        has_audio: 0,
        has_pdf: 0,
        checklist_summary: '',
        is_shared: 0,
        preview_override: null,
        layout_override: null,
        mood: null,
        event_date: null,
        location_name: null,
        sort_order: 0,
        created_at: now,
        updated_at: now,
        category_id: null,
        color_hex: null,
      });
    },
    __clearNotes: () => {
      notes.length = 0;
    },
    __getNotes: () => notes,
  };

  return {
    getDatabase: async () => db,
    closeDatabase: async () => {},
  };
});

import * as Haptics from 'expo-haptics';
import * as LocalAuthentication from 'expo-local-authentication';
import { DEFAULT_APP_SETTINGS } from '../db/settingsRepo';
import {
  createFolder,
  deleteFolder,
  listFolders,
  reorderFolders,
  updateFolder,
} from '../db/foldersRepo';
import {
  birthdayOccursOnDate,
  deleteBirthday,
  getNextBirthdayOccurrence,
  groupBirthdaysByWindow,
  listBirthdays,
  saveBirthday,
} from '../db/birthdaysRepo';
import { getDatabase } from '../db/database';
import {
  getBiometricCapability,
  resolveBiometricCapabilityFromTypes,
} from '../security/keyManager';
import { derivePinVerifier, verifyPinDigest } from '../security/crypto';
import {
  setHapticsEnabledPreference,
  triggerHapticError,
  triggerHapticSelection,
} from '../utils/haptics';
import {
  deriveAutoCredentialTitle,
  getVaultEntrySubtitle,
  groupVaultEntries,
  validateCredentialInput,
} from '../utils/vaultHelpers';
import type { VaultEntry } from '../types/models';
import { scheduleBirthdayNotifications } from '../services/notifications';
import { mapAppError } from '../utils/errors';
import { buildGoogleRedirectUri } from '../services/googleDriveBackup';
import {
  getFolderNoteCounts,
  getNotesCountsSummary,
  queryNoteListItems,
} from '../db/notesRepo';
import {
  resolveNoteInitialEditMode,
  shouldStartNoteReadOnly,
} from '../utils/richText';

describe('MySpace Round 2 — Core Fixes & Features', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    scheduledMocks.length = 0;
    cancelledIds.length = 0;
  });

  test('1. Biometric detection resolves Fingerprint, Face, Biometric & None cleanly', async () => {
    const fpOnly = resolveBiometricCapabilityFromTypes({
      available: true,
      enrolled: true,
      types: [LocalAuthentication.AuthenticationType.FINGERPRINT],
      platformOs: 'android',
    });
    expect(fpOnly.method).toBe('fingerprint');
    expect(fpOnly.label).toBe('Fingerprint Unlock');

    const faceOnly = resolveBiometricCapabilityFromTypes({
      available: true,
      enrolled: true,
      types: [LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION],
      platformOs: 'android',
    });
    expect(faceOnly.method).toBe('face');
    expect(faceOnly.label).toBe('Face Unlock');

    const multiBio = resolveBiometricCapabilityFromTypes({
      available: true,
      enrolled: true,
      types: [
        LocalAuthentication.AuthenticationType.FINGERPRINT,
        LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION,
      ],
      platformOs: 'android',
    });
    expect(multiBio.method).toBe('biometric');
    expect(multiBio.label).toBe('Biometric Unlock');

    const none = resolveBiometricCapabilityFromTypes({
      available: false,
      enrolled: false,
      types: [],
      platformOs: 'android',
    });
    expect(none.method).toBe('none');
    expect(none.enrolled).toBe(false);

    // Fallback path when running without native bridge
    const fallbackCap = await getBiometricCapability();
    expect(fallbackCap.label).toBe('Fingerprint Unlock');
  });

  test('2. Haptics control suppresses unwanted vibrations when disabled', () => {
    setHapticsEnabledPreference(false);
    triggerHapticSelection();
    triggerHapticError();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();

    setHapticsEnabledPreference(true);
    triggerHapticError();
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
  });

  test('3. Local-first & Compact Calendar defaults are enforced', () => {
    expect(DEFAULT_APP_SETTINGS.calendarDensity).toBe('compact');
    expect(DEFAULT_APP_SETTINGS.cloudSyncEnabled).toBe(false);
    expect(DEFAULT_APP_SETTINGS.cloudSyncMode).toBe('off');
    expect(DEFAULT_APP_SETTINGS.cloudSyncWifiOnly).toBe(true);
    expect(DEFAULT_APP_SETTINGS.hapticsEnabled).toBe(true);
  });

  test('4. PBKDF2 PIN verifier derives & validates accurately across iterations', async () => {
    const rec = await derivePinVerifier('4917', undefined, 5000);
    expect(await verifyPinDigest('4917', rec)).toBe(true);
    expect(await verifyPinDigest('9999', rec)).toBe(false);
  });

  test('5. Simplified Add Credential validation & clean Auto-Title generation', () => {
    expect(validateCredentialInput({ username: '', password: 'secret' }).valid).toBe(false);
    expect(validateCredentialInput({ username: 'user@x.com', password: '' }).valid).toBe(false);
    expect(validateCredentialInput({ username: 'user@x.com', password: 'secret' }).valid).toBe(true);

    expect(deriveAutoCredentialTitle({ title: '  Work GitHub  ', url: 'https://github.com' })).toBe(
      'Work GitHub',
    );
    expect(deriveAutoCredentialTitle({ url: 'https://www.github.com/login', username: 'maury' })).toBe(
      'Github',
    );
    expect(deriveAutoCredentialTitle({ username: 'alex@myspace.app' })).toBe('alex@myspace.app');
    expect(deriveAutoCredentialTitle({})).toBe('New Credential');
  });

  test('6. Folders support Create, Subfolder, Rename, Reorder, Colour, Favourite, Hide, Archive & Delete', async () => {
    const f1 = await createFolder({ name: 'Work', colorHex: '#4F5D95' });
    const f2 = await createFolder({ name: 'Personal', colorHex: '#3E8473', isFavourite: true });
    const sub = await createFolder({ name: 'Taxes 2026', parentId: f1.id });

    await reorderFolders([f2.id, f1.id, sub.id]);
    await updateFolder(f1.id, { name: 'Office', colorHex: '#B57424' });
    await updateFolder(sub.id, { isHidden: true });
    await updateFolder(f2.id, { isArchived: true });

    const active = await listFolders({ includeArchived: false, includeHidden: false });
    expect(active.map((f) => f.id)).toEqual([f1.id]);
    expect(active[0].name).toBe('Office');

    const db: any = await getDatabase();
    db.__seedNote('note_100', f1.id);
    await deleteFolder(f1.id, null);
    const notesAfter = db.__getNotes();
    expect(notesAfter.find((n: any) => n.id === 'note_100')?.folder_id).toBeNull();
  });

  test('7. Birthdays repository, annual leap-year matching, grouping & notifications work cleanly', async () => {
    expect(birthdayOccursOnDate('1998-05-14', '2026-05-14')).toBe(true);
    expect(birthdayOccursOnDate('1998-05-14', '2028-05-14')).toBe(true);
    expect(birthdayOccursOnDate('2000-02-29', '2026-02-28')).toBe(true);
    expect(birthdayOccursOnDate('2000-02-29', '2028-02-29')).toBe(true);

    const occToday = getNextBirthdayOccurrence('1998-05-14', '2026-05-14');
    expect(occToday.isToday).toBe(true);
    expect(occToday.turningAge).toBe(28);

    const rahul = await saveBirthday({
      personName: 'Rahul',
      birthDateISO: '1997-11-30',
      relationship: 'Best Friend',
      note: 'Dark chocolate cake',
      reminderOffsets: [0, 1440],
    });
    await saveBirthday({
      personName: 'Ananya',
      birthDateISO: '0000-12-03',
      relationship: 'Family',
      reminderOffsets: [10080],
    });

    const all = await listBirthdays('Rahul');
    expect(all).toHaveLength(1);

    const grouped = groupBirthdaysByWindow(await listBirthdays(), '2026-11-30');
    expect(grouped.today.map((x) => x.record.personName)).toEqual(['Rahul']);
    expect(grouped.thisWeek.map((x) => x.record.personName)).toEqual(['Ananya']);

    const notifIds = await scheduleBirthdayNotifications(rahul, false, {
      calendar: true,
      notes: true,
      checklists: true,
      journal: true,
      custom: true,
      birthdays: true,
    });
    expect(notifIds).toHaveLength(2);
    expect(scheduledMocks[0].content.title).toBe("Today's Birthday");
    expect(scheduledMocks[0].content.body).toBe(
      "It's Rahul's birthday today. Don't forget to wish them!",
    );
    expect(scheduledMocks[0].content.data.route).toBe('Birthdays');

    await deleteBirthday(rahul.id);
    expect((await listBirthdays()).some((b) => b.id === rahul.id)).toBe(false);
  });

  test('8. Error translator never leaks SQL/technical jargon into user messages', () => {
    const cases = [
      new Error('Error code 19: FOREIGN KEY constraint failed'),
      new Error('GOOGLE_CLIENT_NOT_CONFIGURED oauth client missing'),
      new Error('SQLITE_BUSY: database is locked'),
    ];
    for (const c of cases) {
      const mapped = mapAppError(c);
      expect(mapped.title + ' ' + mapped.message).not.toMatch(/SQL|foreign key|OAuth|Client ID|error code 19/i);
    }
  });

  test('9. Google Drive redirect URI uses reversed client scheme for Android OAuth IDs', () => {
    expect(buildGoogleRedirectUri('123456789-abcdef.apps.googleusercontent.com')).toBe(
      'com.googleusercontent.apps.123456789-abcdef:/oauth2redirect',
    );
  });

  test('10. Root Notes query excludes foldered notes until a folder is opened', async () => {
    const db: any = await getDatabase();
    db.__clearNotes();

    const folderWork = await createFolder({ name: 'WorkDocs' });
    const folderTrips = await createFolder({ name: 'Trips' });

    db.__seedNote('root_1', null, 'Root Quick Note');
    db.__seedNote('work_1', folderWork.id, 'Work Spec');
    db.__seedNote('work_2', folderWork.id, 'Work Budget');
    db.__seedNote('trip_1', folderTrips.id, 'Kyoto Plan');

    const rootNotes = await queryNoteListItems({ smartView: 'all', rootOnly: true });
    expect(rootNotes.map((n) => n.id)).toEqual(['root_1']);

    const workNotes = await queryNoteListItems({ smartView: 'all', folderId: folderWork.id });
    expect(workNotes.map((n) => n.id)).toEqual(['work_1', 'work_2']);

    const tripNotes = await queryNoteListItems({ smartView: 'all', folderId: folderTrips.id });
    expect(tripNotes.map((n) => n.id)).toEqual(['trip_1']);

    const folderCounts = await getFolderNoteCounts();
    expect(folderCounts[folderWork.id]).toBe(2);
    expect(folderCounts[folderTrips.id]).toBe(1);

    const summary = await getNotesCountsSummary();
    expect(summary.total).toBe(4);
    expect(summary.root).toBe(1);
  });

  test('11. Vault derives app/website titles and groups multiple credentials per app or website into folders', () => {
    expect(
      deriveAutoCredentialTitle({
        appName: 'Instagram',
        appPackage: 'com.instagram.android',
        username: 'maurya@gmail.com',
      }),
    ).toBe('Instagram');

    expect(
      deriveAutoCredentialTitle({
        appPackage: 'in.amazon.mShop.android.shopping',
        username: 'maurya@gmail.com',
      }),
    ).toBe('Amazon');

    const now = Date.now();
    const mk = (patch: Partial<VaultEntry> & { id: string; title: string }): VaultEntry => ({
      category: 'websites',
      iconName: 'key-round',
      colorHex: '#6D68B5',
      isFavourite: false,
      createdAt: now,
      updatedAt: now,
      username: '',
      password: 'secret',
      url: '',
      pinCode: '',
      recoveryInfo: '',
      notes: '',
      customFields: [],
      ...patch,
    });

    const entries: VaultEntry[] = [
      mk({
        id: 'g1',
        title: 'accounts.google.com',
        url: 'https://accounts.google.com',
        username: 'personal@gmail.com',
      }),
      mk({
        id: 'ig1',
        title: 'Instagram',
        category: 'apps',
        appPackage: 'com.instagram.android',
        appName: 'Instagram',
        username: '@main_handle',
      }),
      mk({
        id: 'gh1',
        title: 'github.com',
        url: 'https://github.com',
        username: 'dev@github.com',
      }),
      mk({
        id: 'g2',
        title: 'mail.google.com',
        url: 'https://mail.google.com',
        username: 'work@gmail.com',
      }),
      mk({
        id: 'ig2',
        title: 'Instagram',
        category: 'apps',
        appPackage: 'com.instagram.android',
        appName: 'Instagram',
        username: '@work_handle',
      }),
    ];

    expect(getVaultEntrySubtitle(entries[1])).toBe('@main_handle · Instagram');
    expect(getVaultEntrySubtitle(entries[2])).toBe('dev@github.com');
    expect(
      getVaultEntrySubtitle(
        mk({ id: 'custom_gh', title: 'Work GitHub', url: 'https://github.com', username: 'dev@github.com' }),
      ),
    ).toBe('dev@github.com · github.com');

    const grouped = groupVaultEntries(entries);
    expect(grouped).toHaveLength(3);

    expect(grouped[0].kind).toBe('folder');
    if (grouped[0].kind === 'folder') {
      expect(grouped[0].label).toBe('google.com');
      expect(grouped[0].entries.map((e) => e.id)).toEqual(['g1', 'g2']);
    }

    expect(grouped[1].kind).toBe('folder');
    if (grouped[1].kind === 'folder') {
      expect(grouped[1].label).toBe('Instagram');
      expect(grouped[1].entries.map((e) => e.id)).toEqual(['ig1', 'ig2']);
    }

    expect(grouped[2].kind).toBe('single');
    if (grouped[2].kind === 'single') {
      expect(grouped[2].entry.id).toBe('gh1');
    }
  });

  test('12. Saved notes follow explicit Read/Edit mode preferences without double-tap gesture', () => {
    expect(shouldStartNoteReadOnly('note_existing_1')).toBe(true);
    expect(shouldStartNoteReadOnly(undefined)).toBe(false);
    expect(shouldStartNoteReadOnly('')).toBe(false);

    expect(
      resolveNoteInitialEditMode({ noteId: 'note_1', noteOpenMode: 'read' }),
    ).toBe(false);
    expect(
      resolveNoteInitialEditMode({ noteId: 'note_1', noteOpenMode: 'edit' }),
    ).toBe(true);
    expect(
      resolveNoteInitialEditMode({
        noteId: 'note_1',
        noteOpenMode: 'remember',
        lastNoteWasEditing: true,
      }),
    ).toBe(true);
    expect(
      resolveNoteInitialEditMode({
        noteId: 'note_1',
        noteOpenMode: 'remember',
        lastNoteWasEditing: false,
      }),
    ).toBe(false);
    expect(
      resolveNoteInitialEditMode({ noteId: undefined, noteOpenMode: 'read' }),
    ).toBe(true);
  });
});
