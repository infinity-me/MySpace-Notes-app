import { performance } from 'perf_hooks';
import {
  addChecklistItem,
  filterAndSortChecklistLists,
  sortChecklistItems,
} from '../db/checklistsRepo';
import {
  createAudioNote,
  loadInterruptedAudioDraft,
  saveInterruptedAudioDraft,
} from '../db/audioRepo';
import { applyIncomingSyncBatch, SqlDbAdapter, SyncOperation } from '../sync/opLog';
import { createBlock, insertDictatedTextAtCursor } from '../utils/richText';
import { ChecklistList } from '../types/models';

const mockAppSettingsTable = new Map<string, string>();
const mockAudioRowsTable = new Map<string, Record<string, unknown>>();

jest.mock('expo-file-system', () => {
  class MockFile {
    uri: string;
    exists = true;
    size = 4096;
    constructor(...parts: Array<string | { uri: string }>) {
      const strs = parts.map((p) => (typeof p === 'string' ? p : p.uri));
      this.uri = strs.join('/');
    }
    async copy(_dest: MockFile) {
      return undefined;
    }
    async bytes() {
      return new Uint8Array([1, 2, 3, 4]);
    }
    write(_b: Uint8Array) {}
    delete() {}
  }
  class MockDirectory {
    uri: string;
    exists = true;
    constructor(...parts: Array<string | { uri: string }>) {
      const strs = parts.map((p) => (typeof p === 'string' ? p : p.uri));
      this.uri = strs.join('/');
    }
    create() {}
  }
  return {
    File: MockFile,
    Directory: MockDirectory,
    Paths: { document: 'file:///mock_doc' },
  };
});

jest.mock('../services/attachments', () => ({
  copyUriToPrivateAttachments: jest.fn(async (uri: string, name: string) => ({
    uri: `file:///mock_doc/attachments/${name}`,
    sizeBytes: 12345,
    sourceWas: uri,
  })),
}));

jest.mock('../sync/mobileSyncStore', () => ({
  enqueueLocalSyncOp: jest.fn(() => {
    // Even if sync queue throws or is off, local save must succeed
    throw new Error('Sync offline');
  }),
}));

jest.mock('../db/database', () => ({
  getDatabase: jest.fn(async () => ({
    async execAsync() {},
    async runAsync(sql: string, ...params: unknown[]) {
      if (sql.includes('value_json')) {
        throw new Error('no such column: value_json');
      }
      if (sql.includes('INSERT OR REPLACE INTO app_settings (key, value)')) {
        mockAppSettingsTable.set(String(params[0]), String(params[1]));
      } else if (sql.includes('DELETE FROM app_settings WHERE key = ?')) {
        mockAppSettingsTable.delete(String(params[0]));
      } else if (sql.includes('INSERT OR REPLACE INTO audio_notes')) {
        mockAudioRowsTable.set(String(params[0]), {
          id: params[0],
          title: params[1],
          audio_uri: params[2],
          duration_ms: params[3],
          size_bytes: params[4],
        });
      }
    },
    async getFirstAsync(sql: string, ...params: unknown[]) {
      if (sql.includes('value_json')) {
        throw new Error('no such column: value_json');
      }
      if (sql.includes('SELECT value FROM app_settings WHERE key = ?')) {
        const val = mockAppSettingsTable.get(String(params[0]));
        return val !== undefined ? { value: val } : null;
      }
      if (sql.includes('SELECT * FROM audio_notes WHERE id = ?')) {
        return mockAudioRowsTable.get(String(params[0])) ?? null;
      }
      return null;
    },
    async getAllAsync() {
      return [];
    },
    async withTransactionAsync(fn: () => Promise<void>) {
      await fn();
    },
  })),
}));

describe('MySpace v2.1.0 Corrective Verification', () => {
  beforeEach(() => {
    mockAppSettingsTable.clear();
    mockAudioRowsTable.clear();
  });

  it('saves and loads interrupted audio drafts via app_settings.value without value_json errors', async () => {
    await saveInterruptedAudioDraft({
      uri: 'file:///cache/rec_01.m4a',
      durationMs: 4200,
      waveform: [0.3, 0.7],
      recordedAt: 1700000000000,
    });
    const loaded = await loadInterruptedAudioDraft();
    expect(loaded).not.toBeNull();
    expect(loaded?.uri).toBe('file:///cache/rec_01.m4a');
    expect(loaded?.durationMs).toBe(4200);

    await saveInterruptedAudioDraft(null);
    const cleared = await loadInterruptedAudioDraft();
    expect(cleared).toBeNull();
  });

  it('saves audio notes completely offline even if sync queuing throws', async () => {
    const rec = await createAudioNote({
      title: 'Morning Walk Note',
      tempUri: '/data/user/0/app/cache/audio_99.m4a',
      durationMs: 6500,
      waveform: [0.2, 0.8],
    });
    expect(rec.title).toBe('Morning Walk Note');
    expect(rec.audioUri).toContain('/mock_doc/attachments/');
    expect(mockAudioRowsTable.has(rec.id)).toBe(true);
  });

  it('applies audio_note sync operations idempotently in opLog', async () => {
    const audioMap = new Map<string, Record<string, unknown>>();
    const opsSet = new Set<string>();
    const db: SqlDbAdapter = {
      async getFirstAsync<T>(sql: string, ...params: unknown[]): Promise<T | null> {
        if (sql.includes('SELECT op_id FROM sync_ops')) {
          return opsSet.has(String(params[0])) ? ({ op_id: String(params[0]) } as T) : null;
        }
        return null;
      },
      async getAllAsync<T>() {
        return [] as T[];
      },
      async runAsync(sql: string, ...params: unknown[]) {
        if (sql.includes('INSERT OR REPLACE INTO audio_notes')) {
          audioMap.set(String(params[0]), { id: params[0], title: params[1] });
        } else if (sql.includes('INSERT OR IGNORE INTO sync_ops')) {
          opsSet.add(String(params[0]));
        }
      },
      async withTransactionAsync(fn) {
        await fn();
      },
    };
    const op: SyncOperation = {
      opId: 'op_aud_1',
      entityType: 'audio_note',
      entityId: 'aud_1',
      opType: 'upsert',
      deviceId: 'dev_win',
      hlc: '0000000000001-0001-dev_win',
      revision: 1,
      schemaVersion: 2,
      createdAt: Date.now(),
      payload: {
        title: 'Desktop Memo',
        audioUri: 'file:///audio/aud_1.webm',
        durationMs: 3200,
        sizeBytes: 2048,
        waveform: [0.4],
        transcript: '',
      },
    };
    const res = await applyIncomingSyncBatch(db, [op], 'dev_android');
    expect(res.appliedCount).toBe(1);
    expect(audioMap.get('aud_1')?.title).toBe('Desktop Memo');
  });

  it('sorts checklist items with pending first, completed first, and scales cleanly', () => {
    const items = [
      { id: '1', listId: 'l1', section: 'General', text: 'Milk', description: '', completed: true, priority: 'medium' as const, colorHex: null, dueDate: null, reminderAt: null, sortOrder: 0, createdAt: 10 },
      { id: '2', listId: 'l1', section: 'General', text: 'Apples', description: '', completed: false, priority: 'high' as const, colorHex: null, dueDate: null, reminderAt: null, sortOrder: 1, createdAt: 20 },
    ];
    expect(sortChecklistItems(items, 'completion').map((x) => x.id)).toEqual(['2', '1']);
    expect(sortChecklistItems(items, 'completed_first').map((x) => x.id)).toEqual(['1', '2']);
    expect(sortChecklistItems(items, 'alpha').map((x) => x.text)).toEqual(['Apples', 'Milk']);

    const manyLists: ChecklistList[] = Array.from({ length: 400 }, (_, i) => ({
      id: `lst_${i}`,
      title: `Checklist ${i}`,
      description: '',
      categoryId: i % 3 === 0 ? 'cat_work' : null,
      tags: ['tag'],
      colorHex: '#B57424',
      sortMode: 'manual',
      isPinned: i % 50 === 0,
      linkedNoteId: null,
      isSample: false,
      items: items.map((x, j) => ({ ...x, id: `${i}_${j}`, listId: `lst_${i}` })),
      createdAt: i,
      updatedAt: i * 10,
    }));

    const t0 = performance.now();
    const out = filterAndSortChecklistLists(manyLists, {
      query: 'Apples',
      filter: 'all',
      sortBy: 'completion_desc',
    });
    const elapsed = performance.now() - t0;
    expect(out.length).toBe(400);
    expect(elapsed).toBeLessThan(80);
  });

  it('inserts voice typing transcript at the exact active block cursor position with formatting intact', () => {
    const b1 = {
      id: 'blk_a',
      type: 'paragraph' as const,
      spans: [{ text: 'Hello ' }, { text: 'world!', style: { bold: true } }],
    };
    const b2 = createBlock('paragraph', 'Second paragraph');

    const updated = insertDictatedTextAtCursor(
      [b1, b2],
      'नमस्ते',
      'cursor',
      { blockId: 'blk_a', start: 6, end: 6 },
    );
    expect(updated[0].spans.map((s) => s.text).join('')).toBe('Hello नमस्ते world!');
    expect(updated[0].spans.some((s) => s.style?.bold)).toBe(true);

    const appended = insertDictatedTextAtCursor([b1], 'End note', 'append', null);
    expect(appended.length).toBe(2);
    expect(appended[1].spans[0].text).toBe('End note');
  });
});

// Keep addChecklistItem reference check typed cleanly
void addChecklistItem;
