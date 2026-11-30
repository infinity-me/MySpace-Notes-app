import { getDatabase } from './database';
import { ensureDefaultCategories } from './foldersRepo';

const SAMPLE_CLEANED_KEY = 'legacy_sample_cleaned_v1';

/**
 * Ensures default categories exist and removes any legacy pre-seeded sample records
 * (strictly rows with is_sample = 1) from earlier installs without affecting user content.
 * MySpace starts clean with no pre-filled sample notes, tasks, events, or stickies.
 */
export async function cleanupLegacySampleData(): Promise<boolean> {
  await ensureDefaultCategories();
  const db = await getDatabase();
  const alreadyCleaned = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    SAMPLE_CLEANED_KEY,
  );
  if (alreadyCleaned?.value === '1') {
    return false;
  }

  const sampleCount = await countSampleRecords();
  if (sampleCount > 0) {
    await clearSampleData();
  }

  await db.runAsync(
    'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)',
    SAMPLE_CLEANED_KEY,
    '1',
  );
  return sampleCount > 0;
}

/**
 * Retained for backward compatibility with startup callers; performs zero seeding
 * and runs legacy sample cleanup instead.
 */
export async function seedSampleDataIfFirstLaunch(): Promise<boolean> {
  return cleanupLegacySampleData();
}

export async function clearSampleData(): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const sampleNotes = await db.getAllAsync<{ id: string }>(
      'SELECT id FROM notes WHERE is_sample = 1',
    );
    for (const row of sampleNotes) {
      await db.runAsync('DELETE FROM notes_fts WHERE note_id = ?', row.id);
    }
    await db.runAsync('DELETE FROM notes WHERE is_sample = 1');
    await db.runAsync('DELETE FROM checklist_lists WHERE is_sample = 1');
    await db.runAsync('DELETE FROM sticky_notes WHERE is_sample = 1');
    await db.runAsync('DELETE FROM calendar_events WHERE is_sample = 1');

    // Remove legacy sample-only folders if they now have zero notes
    const seededRow = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_settings WHERE key = 'sample_seeded_v1'",
    );
    if (seededRow?.value === '1') {
      await db.runAsync(
        `DELETE FROM folders
         WHERE name IN ('Personal Space', 'Travel & Places')
           AND id NOT IN (SELECT DISTINCT folder_id FROM notes WHERE folder_id IS NOT NULL)`,
      );
      await db.runAsync(
        `DELETE FROM tags
         WHERE name IN ('focus', 'mindfulness', 'kyoto')
           AND id NOT IN (SELECT DISTINCT tag_id FROM note_tags)`,
      );
      await db.runAsync("DELETE FROM app_settings WHERE key = 'sample_seeded_v1'");
    }
  });
}

export async function countSampleRecords(): Promise<number> {
  const db = await getDatabase();
  const [n, c, s, e] = await Promise.all([
    db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM notes WHERE is_sample = 1'),
    db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM checklist_lists WHERE is_sample = 1'),
    db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM sticky_notes WHERE is_sample = 1'),
    db.getFirstAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM calendar_events WHERE is_sample = 1'),
  ]);
  return (n?.cnt ?? 0) + (c?.cnt ?? 0) + (s?.cnt ?? 0) + (e?.cnt ?? 0);
}
