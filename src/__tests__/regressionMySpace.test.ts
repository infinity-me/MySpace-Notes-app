import {
  addAttachmentRecord,
  addLinkPreviewRecord,
  syncNoteAttachmentStats,
} from '../db/notesRepo';
import { addGratitudeEntry, listGratitudeEntries, deleteGratitudeEntry } from '../db/gratitudeRepo';
import { upsertCalendarEvent, listAllCalendarEvents } from '../db/calendarRepo';
import { DEFAULT_APP_SETTINGS, DEFAULT_WIDGET_CONFIGS } from '../db/settingsRepo';
import { seedSampleDataIfFirstLaunch, countSampleRecords } from '../db/sampleData';
import { mapAppError, AppUserError } from '../utils/errors';
import {
  decryptBytesWithPassphrase,
  encryptBytesWithPassphrase,
  sha256Hex,
} from '../security/crypto';
import { inspectBackupZipBytes } from '../services/backupSync';
import { zipSync, strToU8, strFromU8 } from 'fflate';
import { createEmptyDocument } from '../utils/richText';

// In-memory relational mock simulating SQLite PRAGMA foreign_keys = ON behavior cleanly
jest.mock('../db/database', () => {
  const tables: {
    notes: Record<string, any>[];
    attachments: Record<string, any>[];
    note_links: Record<string, any>[];
    note_tags: Record<string, any>[];
    tags: Record<string, any>[];
    categories: Record<string, any>[];
    gratitude_entries: Record<string, any>[];
    calendar_events: Record<string, any>[];
    checklist_lists: Record<string, any>[];
    sticky_notes: Record<string, any>[];
    app_settings: Record<string, any>[];
    notes_fts: Record<string, any>[];
    folders: Record<string, any>[];
  } = {
    notes: [],
    attachments: [],
    note_links: [],
    note_tags: [],
    tags: [],
    categories: [],
    gratitude_entries: [],
    calendar_events: [],
    checklist_lists: [],
    sticky_notes: [],
    app_settings: [],
    notes_fts: [],
    folders: [],
  };

  const db = {
    withTransactionAsync: async (fn: () => Promise<void>) => {
      await fn();
    },
    getFirstAsync: async (sql: string, ...params: any[]) => {
      const s = sql.trim().toLowerCase();
      if (s.includes('select id from notes where id = ?')) {
        return tables.notes.find((n) => n.id === params[0]) ?? null;
      }
      if (s.includes('select id, created_at, is_locked, sort_order from notes where id = ?')) {
        return tables.notes.find((n) => n.id === params[0]) ?? null;
      }
      if (s.includes('select id, title, plain_text, is_locked, is_hidden, is_deleted from notes where id = ?')) {
        return tables.notes.find((n) => n.id === params[0]) ?? null;
      }
      if (s.includes('select count(*) as cnt from note_links where note_id = ?')) {
        return { cnt: tables.note_links.filter((l) => l.note_id === params[0]).length };
      }
      if (s.includes('select count(*) as cnt from categories')) {
        return { cnt: tables.categories.length };
      }
      if (s.includes('select count(*) as cnt from notes where is_sample = 1')) {
        return { cnt: tables.notes.filter((n) => n.is_sample === 1).length };
      }
      if (s.includes('select count(*) as cnt from checklist_lists where is_sample = 1')) {
        return { cnt: tables.checklist_lists.filter((n) => n.is_sample === 1).length };
      }
      if (s.includes('select count(*) as cnt from sticky_notes where is_sample = 1')) {
        return { cnt: tables.sticky_notes.filter((n) => n.is_sample === 1).length };
      }
      if (s.includes('select count(*) as cnt from calendar_events where is_sample = 1')) {
        return { cnt: tables.calendar_events.filter((n) => n.is_sample === 1).length };
      }
      if (s.includes('from app_settings where key = ?')) {
        return tables.app_settings.find((r) => r.key === params[0]) ?? null;
      }
      if (s.includes('from calendar_events where id = ?')) {
        return tables.calendar_events.find((e) => e.id === params[0]) ?? null;
      }
      if (s.includes('from gratitude_entries where id = ?')) {
        return tables.gratitude_entries.find((g) => g.id === params[0]) ?? null;
      }
      return null;
    },
    getAllAsync: async (sql: string, ...params: any[]) => {
      const s = sql.trim().toLowerCase();
      if (s.includes('from attachments where note_id = ?')) {
        return tables.attachments.filter((a) => a.note_id === params[0]);
      }
      if (s.includes('from note_tags')) {
        return [];
      }
      if (s.includes('from note_links where note_id = ?')) {
        return tables.note_links.filter((l) => l.note_id === params[0]);
      }
      if (s.includes('from gratitude_entries where note_id = ?')) {
        return tables.gratitude_entries.filter((g) => g.note_id === params[0]);
      }
      if (s.includes('from gratitude_entries')) {
        let rows = [...tables.gratitude_entries];
        if (params.length > 0 && s.includes('date_iso = ?')) {
          rows = rows.filter((g) => g.date_iso === params[0]);
        }
        return rows;
      }
      if (s.includes('from calendar_events')) {
        return [...tables.calendar_events];
      }
      return [];
    },
    runAsync: async (sql: string, ...params: any[]) => {
      const s = sql.trim().toLowerCase();
      if (s.startsWith('insert into notes (')) {
        const id = params[0];
        if (!tables.notes.some((n) => n.id === id)) {
          tables.notes.push({
            id,
            title: params[1] ?? '',
            excerpt: params[2] ?? '',
            plain_text: params[3] ?? '',
            kind: params[5] ?? 'note',
            attachment_count: 0,
            is_sample: 0,
            is_locked: 0,
            is_deleted: 0,
            is_hidden: 0,
          });
        }
        return;
      }
      if (s.startsWith('insert into attachments (')) {
        const noteId = params[1];
        const parentExists = tables.notes.some((n) => n.id === noteId);
        if (!parentExists) {
          throw new Error('Error code 19: FOREIGN KEY constraint failed');
        }
        tables.attachments.push({
          id: params[0],
          note_id: noteId,
          type: params[2],
          uri: params[3],
          thumbnail_uri: params[4],
          name: params[5],
          mime_type: params[6],
          size_bytes: params[7],
        });
        return;
      }
      if (s.startsWith('insert into note_links (')) {
        const noteId = params[1];
        if (!tables.notes.some((n) => n.id === noteId)) {
          throw new Error('Error code 19: FOREIGN KEY constraint failed');
        }
        tables.note_links.push({ id: params[0], note_id: noteId, url: params[2] });
        return;
      }
      if (s.startsWith('update notes set attachment_count')) {
        const noteId = params[6];
        const note = tables.notes.find((n) => n.id === noteId);
        if (note) {
          note.attachment_count = params[0];
          note.has_audio = params[2];
          note.has_pdf = params[3];
        }
        return;
      }
      if (s.startsWith('delete from notes_fts')) {
        tables.notes_fts = tables.notes_fts.filter((r) => r.note_id !== params[0]);
        return;
      }
      if (s.startsWith('insert into notes_fts')) {
        tables.notes_fts.push({ note_id: params[0], title: params[1] });
        return;
      }
      if (s.startsWith('insert or ignore into categories')) {
        if (!tables.categories.some((c) => c.id === params[0])) {
          tables.categories.push({ id: params[0], name: params[1] });
        }
        return;
      }
      if (s.startsWith('insert or replace into app_settings')) {
        tables.app_settings = tables.app_settings.filter((r) => r.key !== params[0]);
        tables.app_settings.push({ key: params[0], value: params[1] });
        return;
      }
      if (s.startsWith('insert or replace into gratitude_entries') || s.startsWith('insert into gratitude_entries')) {
        if (s.startsWith('insert or replace')) {
          tables.gratitude_entries = tables.gratitude_entries.filter((g) => g.id !== params[0]);
        }
        tables.gratitude_entries.push({
          id: params[0],
          content: params[1],
          date_iso: params[2],
          mood: params[3],
          category: params[4],
          note_id: params[5],
          created_at: params[6],
          updated_at: params[7],
        });
        return;
      }
      if (s.startsWith('delete from gratitude_entries where id = ?')) {
        tables.gratitude_entries = tables.gratitude_entries.filter((g) => g.id !== params[0]);
        return;
      }
      if (s.startsWith('insert or replace into calendar_events')) {
        tables.calendar_events = tables.calendar_events.filter((e) => e.id !== params[0]);
        tables.calendar_events.push({
          id: params[0],
          title: params[1],
          description: params[2],
          date_iso: params[3],
          time_start: params[4],
          time_end: params[5],
          color_hex: params[6],
          category_id: params[7],
          recurrence: params[8],
          reminder_minutes: params[9],
          notification_id: params[10],
          reminder_offsets_json: params[11],
          notification_ids_json: params[12],
          linked_note_id: params[13],
          attachment_uri: params[14],
          is_important: params[15],
          is_sample: params[16],
          created_at: params[17],
          updated_at: params[18],
        });
      }
    },
    __tables: tables,
  };

  return {
    getDatabase: async () => db,
    closeDatabase: async () => {},
  };
});

describe('MySpace Regression & Reliability Suite', () => {
  test('Default theme is Light + Skeuomorphic with Warm Notebook Gold accent and 8 widgets', () => {
    expect(DEFAULT_APP_SETTINGS.themeMode).toBe('light');
    expect(DEFAULT_APP_SETTINGS.morphismStyle).toBe('skeuomorphic');
    expect(DEFAULT_APP_SETTINGS.accentId).toBe('amber');
    expect(DEFAULT_WIDGET_CONFIGS).toHaveLength(8);
    expect(DEFAULT_WIDGET_CONFIGS.some((w) => w.kind === 'calendar')).toBe(true);
  });

  test('Centralised error mapper hides raw SQLite codes and technical jargon', () => {
    const fk = mapAppError(new Error('SQLITE_CONSTRAINT_FOREIGNKEY: Error code 19: FOREIGN KEY constraint failed'));
    expect(fk.message).not.toMatch(/sqlite|foreign key|code 19/i);
    expect(fk.retryable).toBe(true);

    const disk = mapAppError(new Error('ENOSPC: SQLITE_FULL no space left on device'));
    expect(disk.category).toBe('storage');
    expect(disk.message).not.toMatch(/enospc|sqlite/i);

    const bioCancel = mapAppError('user_cancel');
    expect(bioCancel.cancelled).toBe(true);

    const custom = mapAppError(new AppUserError('Clean msg', { title: 'Custom' }));
    expect(custom.title).toBe('Custom');
    expect(custom.message).toBe('Clean msg');
  });

  test('FK regression: attaching voice note, photo, PDF, and link onto an unsaved blank note persists parent note first without Error code 19', async () => {
    const newBlankNoteId = 'note_blank_audio_test';

    // 1. Voice recording saved directly before typing any text
    const audioAtt = await addAttachmentRecord(
      {
        noteId: newBlankNoteId,
        type: 'audio',
        uri: 'file:///audio/voice1.m4a',
        thumbnailUri: null,
        name: 'Voice Note.m4a',
        mimeType: 'audio/mp4',
        sizeBytes: 24500,
        durationMs: 4200,
        waveform: [0.3, 0.8, 0.5],
        sortOrder: 0,
      },
      { title: '', kind: 'audio', document: createEmptyDocument() },
    );
    expect(audioAtt.noteId).toBe(newBlankNoteId);

    // 2. Multiple photos + PDF + Link attached together
    const imgAtt = await addAttachmentRecord({
      noteId: newBlankNoteId,
      type: 'image',
      uri: 'file:///img/p1.jpg',
      thumbnailUri: null,
      name: 'Photo 1.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 102400,
      sortOrder: 1,
    });
    const pdfAtt = await addAttachmentRecord({
      noteId: newBlankNoteId,
      type: 'pdf',
      uri: 'file:///docs/spec.pdf',
      thumbnailUri: null,
      name: 'spec.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 512000,
      sortOrder: 2,
    });
    const link = await addLinkPreviewRecord({
      noteId: newBlankNoteId,
      url: 'https://example.com',
      title: 'Example',
      domain: 'example.com',
    });

    expect(imgAtt.id).toBeTruthy();
    expect(pdfAtt.id).toBeTruthy();
    expect(link.id).toBeTruthy();

    // Ensure syncNoteAttachmentStats does not recurse infinitely!
    await expect(syncNoteAttachmentStats(newBlankNoteId)).resolves.toBeUndefined();
  });

  test('No sample content is created on startup launch', async () => {
    const seeded = await seedSampleDataIfFirstLaunch();
    expect(seeded).toBe(false);
    expect(await countSampleRecords()).toBe(0);
  });

  test('Gratitude notes save, query by date, and delete cleanly', async () => {
    const entry = await addGratitudeEntry({
      content: 'Sunlight through the study window and quiet focus.',
      dateISO: '2026-11-30',
      mood: 'grateful',
      category: 'Daily',
    });
    const fetched = await listGratitudeEntries({ dateISO: '2026-11-30' });
    expect(fetched.some((g) => g.id === entry.id && g.content.includes('Sunlight'))).toBe(true);

    await deleteGratitudeEntry(entry.id);
    const afterDelete = await listGratitudeEntries({ dateISO: '2026-11-30' });
    expect(afterDelete.some((g) => g.id === entry.id)).toBe(false);
  });

  test('Calendar events persist multi-reminder offsets', async () => {
    await upsertCalendarEvent({
      title: 'Team Sync',
      description: 'Quarterly planning',
      dateISO: '2026-12-01',
      timeStart: '10:00',
      timeEnd: '11:00',
      colorHex: '#B57424',
      categoryId: null,
      recurrence: 'weekly',
      reminderMinutesBefore: 15,
      notificationId: 'notif_1',
      reminderOffsets: [0, 15, 60],
      notificationIds: ['notif_0', 'notif_1', 'notif_2'],
      linkedNoteId: null,
      attachmentUri: null,
      isImportant: true,
      isSample: false,
    });
    const list = await listAllCalendarEvents();
    expect(list[0].reminderOffsets).toEqual([0, 15, 60]);
    expect(list[0].notificationIds).toEqual(['notif_0', 'notif_1', 'notif_2']);
  });

  test('Passphrase encryption + ZIP manifest SHA-256 verification detects tampering', async () => {
    const plain = strToU8(JSON.stringify({ secret: 'top-secret-vault-123' }));
    const sealed = await encryptBytesWithPassphrase(plain, 'StrongPass!99');
    const decrypted = await decryptBytesWithPassphrase(sealed, 'StrongPass!99');
    expect(strFromU8(decrypted)).toContain('top-secret-vault-123');
    await expect(decryptBytesWithPassphrase(sealed, 'WrongPass')).rejects.toThrow();

    const dbBytes = strToU8(JSON.stringify({ format: 'myspace-backup-v2', tables: { notes: [] } }));
    const manifest = {
      format: 'myspace-zip-v2',
      appName: 'MySpace',
      appVersion: '1.0.0',
      exportedAt: Date.now(),
      encryptedSensitive: false,
      counts: { notes: 0, attachments: 0, checklists: 0, stickies: 0, calendarEvents: 0, gratitudeEntries: 0, vaultEntries: 0 },
      files: {
        'database.json': { sha256: sha256Hex(dbBytes), sizeBytes: dbBytes.byteLength },
      },
    };
    const validZip = zipSync({
      'database.json': dbBytes,
      'manifest.json': strToU8(JSON.stringify(manifest)),
    });
    const ok = inspectBackupZipBytes(validZip);
    expect(ok.checksumVerified).toBe(true);

    // Tamper database.json while keeping old manifest hash
    const tamperedZip = zipSync({
      'database.json': strToU8('{"tampered":true}'),
      'manifest.json': strToU8(JSON.stringify(manifest)),
    });
    expect(() => inspectBackupZipBytes(tamperedZip)).toThrow();
  });
});
