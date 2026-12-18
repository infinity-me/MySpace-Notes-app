import * as SQLite from 'expo-sqlite';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

interface Migration {
  version: number;
  name: string;
  sql?: string;
  run?: (db: SQLite.SQLiteDatabase) => Promise<void>;
}

async function addColumnIfMissing(
  db: SQLite.SQLiteDatabase,
  table: string,
  column: string,
  definition: string,
): Promise<void> {
  const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!cols.some((c) => c.name === column)) {
    await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        icon TEXT NOT NULL,
        color_hex TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        parent_id TEXT,
        color_hex TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT 'folder',
        is_private INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        color_hex TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT 'layers',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS smart_collections (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT 'sparkles',
        color_hex TEXT NOT NULL,
        filter_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL UNIQUE,
        color_hex TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        excerpt TEXT NOT NULL DEFAULT '',
        plain_text TEXT NOT NULL DEFAULT '',
        document_json TEXT NOT NULL DEFAULT '{}',
        encrypted_payload TEXT,
        kind TEXT NOT NULL DEFAULT 'note',
        folder_id TEXT,
        category_id TEXT,
        color_hex TEXT,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        is_favourite INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        is_locked INTEGER NOT NULL DEFAULT 0,
        is_hidden INTEGER NOT NULL DEFAULT 0,
        is_deleted INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        preview_override TEXT,
        layout_override TEXT,
        appearance_json TEXT NOT NULL DEFAULT '{}',
        mood TEXT,
        event_date TEXT,
        location_name TEXT,
        memory_type TEXT,
        journal_period TEXT,
        gratitude_json TEXT NOT NULL DEFAULT '[]',
        goal_text TEXT NOT NULL DEFAULT '',
        habit_notes TEXT NOT NULL DEFAULT '',
        prompt_used TEXT NOT NULL DEFAULT '',
        checklist_done INTEGER NOT NULL DEFAULT 0,
        checklist_total INTEGER NOT NULL DEFAULT 0,
        attachment_count INTEGER NOT NULL DEFAULT 0,
        cover_thumbnail_uri TEXT,
        has_audio INTEGER NOT NULL DEFAULT 0,
        has_pdf INTEGER NOT NULL DEFAULT 0,
        has_links INTEGER NOT NULL DEFAULT 0,
        is_shared INTEGER NOT NULL DEFAULT 0,
        word_count INTEGER NOT NULL DEFAULT 0,
        is_sample INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS note_tags (
        note_id TEXT NOT NULL,
        tag_id TEXT NOT NULL,
        PRIMARY KEY (note_id, tag_id),
        FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE,
        FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS collection_notes (
        collection_id TEXT NOT NULL,
        note_id TEXT NOT NULL,
        PRIMARY KEY (collection_id, note_id),
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
        FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY NOT NULL,
        note_id TEXT NOT NULL,
        type TEXT NOT NULL,
        uri TEXT NOT NULL,
        thumbnail_uri TEXT,
        name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        caption TEXT NOT NULL DEFAULT '',
        duration_ms INTEGER NOT NULL DEFAULT 0,
        waveform_json TEXT NOT NULL DEFAULT '[]',
        transcript TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS note_links (
        id TEXT PRIMARY KEY NOT NULL,
        note_id TEXT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        image_url TEXT,
        domain TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS checklist_lists (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        category_id TEXT,
        color_hex TEXT NOT NULL,
        sort_mode TEXT NOT NULL DEFAULT 'manual',
        is_pinned INTEGER NOT NULL DEFAULT 0,
        linked_note_id TEXT,
        is_sample INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS checklist_items (
        id TEXT PRIMARY KEY NOT NULL,
        list_id TEXT NOT NULL,
        section TEXT NOT NULL DEFAULT 'General',
        text TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        completed INTEGER NOT NULL DEFAULT 0,
        priority TEXT NOT NULL DEFAULT 'medium',
        color_hex TEXT,
        due_date TEXT,
        reminder_at INTEGER,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (list_id) REFERENCES checklist_lists(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sticky_notes (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT '',
        color_hex TEXT NOT NULL DEFAULT '#FFF3B0',
        bg_style TEXT NOT NULL DEFAULT 'matte',
        size TEXT NOT NULL DEFAULT 'medium',
        is_pinned INTEGER NOT NULL DEFAULT 0,
        is_checklist INTEGER NOT NULL DEFAULT 0,
        checklist_json TEXT NOT NULL DEFAULT '[]',
        is_collapsed INTEGER NOT NULL DEFAULT 0,
        pos_x REAL NOT NULL DEFAULT 0,
        pos_y REAL NOT NULL DEFAULT 0,
        z_index INTEGER NOT NULL DEFAULT 1,
        is_sample INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS calendar_events (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        date_iso TEXT NOT NULL,
        time_start TEXT,
        time_end TEXT,
        color_hex TEXT NOT NULL,
        category_id TEXT,
        recurrence TEXT NOT NULL DEFAULT 'none',
        reminder_minutes INTEGER,
        notification_id TEXT,
        linked_note_id TEXT,
        attachment_uri TEXT,
        is_important INTEGER NOT NULL DEFAULT 0,
        is_sample INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS vault_entries (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        encrypted_payload TEXT NOT NULL,
        icon_name TEXT NOT NULL DEFAULT 'key-round',
        color_hex TEXT NOT NULL DEFAULT '#6D68B5',
        is_favourite INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS widget_configs (
        id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL,
        config_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS recent_searches (
        query TEXT PRIMARY KEY NOT NULL,
        searched_at INTEGER NOT NULL
      );

      -- Performance indexes for fast queries over thousands of notes
      CREATE INDEX IF NOT EXISTS idx_notes_listing
        ON notes (is_deleted, is_archived, is_hidden, is_pinned DESC, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_notes_kind_date
        ON notes (kind, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_notes_folder
        ON notes (folder_id, is_deleted, is_archived);
      CREATE INDEX IF NOT EXISTS idx_notes_category
        ON notes (category_id, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_notes_event_date
        ON notes (event_date, is_deleted);
      CREATE INDEX IF NOT EXISTS idx_attachments_note
        ON attachments (note_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_links_note
        ON note_links (note_id);
      CREATE INDEX IF NOT EXISTS idx_checklist_items_list
        ON checklist_items (list_id, sort_order);
      CREATE INDEX IF NOT EXISTS idx_calendar_date
        ON calendar_events (date_iso);
    `,
  },
  {
    version: 2,
    name: 'fts5_search_index',
    sql: `
      CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
        note_id UNINDEXED,
        title,
        plain_text,
        tags_text,
        attachments_text,
        links_text,
        tokenize = 'unicode61'
      );
    `,
  },
  {
    version: 3,
    name: 'gratitude_and_multi_reminders',
    sql: `
      CREATE TABLE IF NOT EXISTS gratitude_entries (
        id TEXT PRIMARY KEY NOT NULL,
        content TEXT NOT NULL,
        date_iso TEXT NOT NULL,
        mood TEXT,
        category TEXT NOT NULL DEFAULT 'general',
        note_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_gratitude_date
        ON gratitude_entries (date_iso DESC, updated_at DESC);

      ALTER TABLE notes ADD COLUMN reminder_at INTEGER;
      ALTER TABLE notes ADD COLUMN notification_id TEXT;
      ALTER TABLE checklist_items ADD COLUMN notification_id TEXT;
      ALTER TABLE calendar_events ADD COLUMN reminder_offsets_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE calendar_events ADD COLUMN notification_ids_json TEXT NOT NULL DEFAULT '[]';
    `,
  },
  {
    version: 4,
    name: 'folders_flags_and_birthdays',
    sql: `
      ALTER TABLE folders ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE folders ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE folders ADD COLUMN is_favourite INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE IF NOT EXISTS birthdays (
        id TEXT PRIMARY KEY NOT NULL,
        person_name TEXT NOT NULL,
        birth_date_iso TEXT NOT NULL,
        relationship TEXT NOT NULL DEFAULT '',
        photo_uri TEXT,
        note TEXT NOT NULL DEFAULT '',
        reminder_offsets_json TEXT NOT NULL DEFAULT '[0]',
        notification_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_birthdays_date
        ON birthdays (birth_date_iso);
    `,
  },
  {
    version: 5,
    name: 'links_audio_events_checklists_v2',
    run: async (db) => {
      await addColumnIfMissing(db, 'notes', 'priority', "TEXT NOT NULL DEFAULT 'medium'");
      await addColumnIfMissing(db, 'notes', 'last_accessed_at', 'INTEGER NOT NULL DEFAULT 0');
      await addColumnIfMissing(db, 'notes', 'revision', 'INTEGER NOT NULL DEFAULT 1');

      await addColumnIfMissing(db, 'note_links', 'favicon_url', 'TEXT');
      await addColumnIfMissing(db, 'note_links', 'cached_thumb_uri', 'TEXT');
      await addColumnIfMissing(db, 'note_links', 'personal_note', "TEXT NOT NULL DEFAULT ''");
      await addColumnIfMissing(db, 'note_links', 'category_id', 'TEXT');
      await addColumnIfMissing(db, 'note_links', 'collection_id', 'TEXT');
      await addColumnIfMissing(db, 'note_links', 'tags_json', "TEXT NOT NULL DEFAULT '[]'");
      await addColumnIfMissing(db, 'note_links', 'is_pinned', 'INTEGER NOT NULL DEFAULT 0');
      await addColumnIfMissing(db, 'note_links', 'is_favourite', 'INTEGER NOT NULL DEFAULT 0');
      await addColumnIfMissing(db, 'note_links', 'is_archived', 'INTEGER NOT NULL DEFAULT 0');
      await addColumnIfMissing(db, 'note_links', 'is_hidden', 'INTEGER NOT NULL DEFAULT 0');
      await addColumnIfMissing(db, 'note_links', 'is_locked', 'INTEGER NOT NULL DEFAULT 0');
      await addColumnIfMissing(db, 'note_links', 'fetched_at', 'INTEGER');

      await addColumnIfMissing(db, 'checklist_lists', 'description', "TEXT NOT NULL DEFAULT ''");
      await addColumnIfMissing(db, 'checklist_lists', 'tags_json', "TEXT NOT NULL DEFAULT '[]'");
      await addColumnIfMissing(db, 'checklist_lists', 'due_date', 'TEXT');
      await addColumnIfMissing(db, 'checklist_lists', 'is_favourite', 'INTEGER NOT NULL DEFAULT 0');
      await addColumnIfMissing(db, 'checklist_lists', 'is_archived', 'INTEGER NOT NULL DEFAULT 0');

      await addColumnIfMissing(db, 'calendar_events', 'event_type', "TEXT NOT NULL DEFAULT 'general'");
      await addColumnIfMissing(db, 'calendar_events', 'is_all_day', 'INTEGER NOT NULL DEFAULT 0');
      await addColumnIfMissing(db, 'calendar_events', 'location', "TEXT NOT NULL DEFAULT ''");
      await addColumnIfMissing(db, 'calendar_events', 'custom_icon', 'TEXT');
      await addColumnIfMissing(db, 'calendar_events', 'priority', "TEXT NOT NULL DEFAULT 'medium'");
      await addColumnIfMissing(db, 'calendar_events', 'recurrence_interval', 'INTEGER NOT NULL DEFAULT 1');
      await addColumnIfMissing(db, 'calendar_events', 'recurrence_weekdays_json', "TEXT NOT NULL DEFAULT '[]'");
      await addColumnIfMissing(db, 'calendar_events', 'recurrence_end_iso', 'TEXT');
      await addColumnIfMissing(db, 'calendar_events', 'completed_at', 'INTEGER');
      await addColumnIfMissing(db, 'calendar_events', 'snoozed_until', 'INTEGER');

      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS saved_links (
          id TEXT PRIMARY KEY NOT NULL,
          url TEXT NOT NULL,
          domain TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          personal_note TEXT NOT NULL DEFAULT '',
          image_url TEXT,
          cached_thumb_uri TEXT,
          favicon_url TEXT,
          category_id TEXT,
          collection_id TEXT,
          tags_json TEXT NOT NULL DEFAULT '[]',
          is_pinned INTEGER NOT NULL DEFAULT 0,
          is_favourite INTEGER NOT NULL DEFAULT 0,
          is_archived INTEGER NOT NULL DEFAULT 0,
          is_hidden INTEGER NOT NULL DEFAULT 0,
          is_locked INTEGER NOT NULL DEFAULT 0,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          fetched_at INTEGER,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_saved_links_updated
          ON saved_links (is_deleted, is_archived, is_pinned DESC, updated_at DESC);

        CREATE TABLE IF NOT EXISTS audio_notes (
          id TEXT PRIMARY KEY NOT NULL,
          title TEXT NOT NULL,
          audio_uri TEXT NOT NULL,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          waveform_json TEXT NOT NULL DEFAULT '[]',
          transcript TEXT NOT NULL DEFAULT '',
          linked_note_id TEXT,
          folder_id TEXT,
          category_id TEXT,
          tags_json TEXT NOT NULL DEFAULT '[]',
          is_pinned INTEGER NOT NULL DEFAULT 0,
          is_favourite INTEGER NOT NULL DEFAULT 0,
          is_archived INTEGER NOT NULL DEFAULT 0,
          is_hidden INTEGER NOT NULL DEFAULT 0,
          is_locked INTEGER NOT NULL DEFAULT 0,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_audio_notes_updated
          ON audio_notes (is_deleted, is_archived, is_pinned DESC, updated_at DESC);

        CREATE INDEX IF NOT EXISTS idx_notes_sort_order
          ON notes (is_deleted, is_archived, sort_order ASC, updated_at DESC);

        CREATE INDEX IF NOT EXISTS idx_notes_created
          ON notes (is_deleted, is_archived, created_at DESC);
      `);
    },
  },
  {
    version: 6,
    name: 'sync_engine_revisions_and_studio_v2',
    run: async (db) => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS note_revisions (
          id TEXT PRIMARY KEY NOT NULL,
          note_id TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          document_json TEXT NOT NULL DEFAULT '{}',
          revision INTEGER NOT NULL DEFAULT 1,
          reason TEXT NOT NULL DEFAULT 'autosave',
          device_id TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_note_revisions_note
          ON note_revisions (note_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS sync_ops (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          op_id TEXT NOT NULL UNIQUE,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          op_type TEXT NOT NULL,
          device_id TEXT NOT NULL,
          hlc TEXT NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          payload_json TEXT NOT NULL DEFAULT '{}',
          schema_version INTEGER NOT NULL DEFAULT 2,
          created_at INTEGER NOT NULL,
          synced_drive INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_sync_ops_hlc ON sync_ops (hlc);
        CREATE INDEX IF NOT EXISTS idx_sync_ops_entity ON sync_ops (entity_type, entity_id);

        CREATE TABLE IF NOT EXISTS sync_tombstones (
          entity_key TEXT PRIMARY KEY NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          deleted_at INTEGER NOT NULL,
          hlc TEXT NOT NULL,
          device_id TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sync_cursors (
          cursor_key TEXT PRIMARY KEY NOT NULL,
          last_hlc TEXT NOT NULL DEFAULT '',
          last_seq INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS paired_devices (
          device_id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          platform TEXT NOT NULL,
          public_key_b64 TEXT NOT NULL,
          verify_code TEXT NOT NULL DEFAULT '',
          host TEXT NOT NULL DEFAULT '',
          port INTEGER NOT NULL DEFAULT 0,
          last_sync_at INTEGER,
          trusted INTEGER NOT NULL DEFAULT 1,
          revoked_at INTEGER,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS attachment_blobs (
          hash_sha256 TEXT PRIMARY KEY NOT NULL,
          local_uri TEXT NOT NULL DEFAULT '',
          mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
          size_bytes INTEGER NOT NULL DEFAULT 0,
          downloaded INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS studio_profiles (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          preset_id TEXT NOT NULL DEFAULT 'classic',
          config_json TEXT NOT NULL DEFAULT '{}',
          is_active INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
    },
  },
];

async function runMigrations(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -8000;
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = await db.getAllAsync<{ version: number }>(
    'SELECT version FROM schema_migrations',
  );
  const applied = new Set(appliedRows.map((r) => r.version));

  for (const m of MIGRATIONS) {
    if (!applied.has(m.version)) {
      await db.withTransactionAsync(async () => {
        if (m.run) {
          await m.run(db);
        } else if (m.sql) {
          await db.execAsync(m.sql);
        }
        await db.runAsync(
          'INSERT OR REPLACE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
          m.version,
          m.name,
          Date.now(),
        );
      });
    }
  }
}

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) return dbInstance;
  if (!initPromise) {
    initPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('vellum_life.db');
      await runMigrations(db);
      dbInstance = db;
      return db;
    })();
  }
  return initPromise;
}

export async function closeDatabase(): Promise<void> {
  if (dbInstance) {
    await dbInstance.closeAsync();
    dbInstance = null;
    initPromise = null;
  }
}
