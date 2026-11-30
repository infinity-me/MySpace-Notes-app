jest.mock('../db/notesRepo', () => ({
  queryNoteListItems: jest.fn(),
}));
jest.mock('../db/checklistsRepo', () => ({
  listChecklists: jest.fn(),
}));
jest.mock('../db/stickiesRepo', () => ({
  listStickyNotes: jest.fn(),
}));
jest.mock('../db/calendarRepo', () => ({
  getUpcomingEvents: jest.fn(),
}));
jest.mock('../db/settingsRepo', () => {
  const actual = jest.requireActual('../db/settingsRepo');
  return {
    ...actual,
    loadWidgetConfigs: jest.fn(),
  };
});

import { buildSanitizedWidgetSnapshot } from '../services/widgets';
import { queryNoteListItems } from '../db/notesRepo';
import { listChecklists } from '../db/checklistsRepo';
import { listStickyNotes } from '../db/stickiesRepo';
import { getUpcomingEvents } from '../db/calendarRepo';
import { loadWidgetConfigs, DEFAULT_WIDGET_CONFIGS } from '../db/settingsRepo';

describe('Widget Privacy & Sanitization Guard', () => {
  test('never leaks locked or hidden note content into home screen widget snapshots', async () => {
    (loadWidgetConfigs as jest.Mock).mockResolvedValue(DEFAULT_WIDGET_CONFIGS);
    (queryNoteListItems as jest.Mock).mockResolvedValue([
      {
        id: 'secret_note_1',
        title: 'My Secret Bank Details',
        excerpt: 'PIN 9988',
        isLocked: true,
        isHidden: false,
        colorHex: '#FAF8F4',
      },
    ]);
    (listChecklists as jest.Mock).mockResolvedValue([]);
    (listStickyNotes as jest.Mock).mockResolvedValue([]);
    (getUpcomingEvents as jest.Mock).mockResolvedValue([]);

    const snap = await buildSanitizedWidgetSnapshot();
    expect(snap.pinnedNote?.isProtected).toBe(true);
    expect(snap.pinnedNote?.title).toBe('Protected Note');
    expect(snap.pinnedNote?.excerpt).not.toContain('9988');
    expect(JSON.stringify(snap)).not.toContain('My Secret Bank Details');
  });

  test('respects showPreview=false widget configuration on unlocked notes', async () => {
    const customCfgs = DEFAULT_WIDGET_CONFIGS.map((c) =>
      c.kind === 'pinned_note' ? { ...c, showPreview: false } : c,
    );
    (loadWidgetConfigs as jest.Mock).mockResolvedValue(customCfgs);
    (queryNoteListItems as jest.Mock).mockResolvedValue([
      {
        id: 'pub_note_1',
        title: 'Project Roadmap',
        excerpt: 'Internal sprint notes',
        isLocked: false,
        isHidden: false,
        colorHex: null,
      },
    ]);
    (listChecklists as jest.Mock).mockResolvedValue([]);
    (listStickyNotes as jest.Mock).mockResolvedValue([]);
    (getUpcomingEvents as jest.Mock).mockResolvedValue([]);

    const snap = await buildSanitizedWidgetSnapshot();
    expect(snap.pinnedNote?.isProtected).toBe(false);
    expect(snap.pinnedNote?.title).toBe('Project Roadmap');
    expect(snap.pinnedNote?.excerpt).toBe('Preview hidden by widget settings');
  });
});
