import { NativeModules, Platform } from 'react-native';
import { queryNoteListItems } from '../db/notesRepo';
import { listChecklists } from '../db/checklistsRepo';
import { listStickyNotes } from '../db/stickiesRepo';
import { getUpcomingEvents } from '../db/calendarRepo';
import { loadWidgetConfigs } from '../db/settingsRepo';
import { WidgetConfig } from '../types/models';

interface VellumWidgetBridgeNative {
  updateWidgetSnapshot(snapshotJson: string): Promise<void>;
  refreshAllWidgets(): Promise<void>;
}

const WidgetBridge: VellumWidgetBridgeNative | undefined =
  NativeModules.VellumWidgetBridge;

export interface SanitizedWidgetPayload {
  updatedAt: number;
  configs: WidgetConfig[];
  pinnedNote: {
    id: string;
    title: string;
    excerpt: string;
    isProtected: boolean;
    colorHex: string | null;
  } | null;
  stickyNote: {
    id: string;
    title: string;
    content: string;
    colorHex: string;
  } | null;
  checklist: {
    id: string;
    title: string;
    done: number;
    total: number;
    items: Array<{ text: string; done: boolean }>;
  } | null;
  upcomingEvents: Array<{
    id: string;
    title: string;
    dateISO: string;
    timeStart: string | null;
    colorHex: string;
  }>;
  dailyJournalPrompt: string;
}

const DAILY_PROMPTS = [
  'What small moment felt unexpectedly grounding today?',
  'One thing you want to let go of before tonight.',
  'A conversation, detail, or scene worth keeping.',
  'What gave your energy a lift today?',
];

export async function buildSanitizedWidgetSnapshot(): Promise<SanitizedWidgetPayload> {
  const [configs, pinnedNotes, allNotes, checklists, stickies, events] =
    await Promise.all([
      loadWidgetConfigs(),
      queryNoteListItems({ smartView: 'pinned', limit: 10 }),
      queryNoteListItems({ smartView: 'all', limit: 20 }),
      listChecklists(),
      listStickyNotes(),
      getUpcomingEvents(7, 4),
    ]);

  const pinnedCfg = configs.find((c) => c.kind === 'pinned_note');
  const candidateNotes = [...pinnedNotes, ...allNotes];
  let chosenNote = pinnedCfg?.boundItemId
    ? candidateNotes.find((n) => n.id === pinnedCfg.boundItemId)
    : pinnedNotes[0] ?? allNotes[0];

  // PRIVACY GUARD: Never expose locked or hidden note contents on home screen widgets
  let pinnedPayload: SanitizedWidgetPayload['pinnedNote'] = null;
  if (chosenNote) {
    if (chosenNote.isLocked || chosenNote.isHidden) {
      pinnedPayload = {
        id: chosenNote.id,
        title: 'Protected Note',
        excerpt: 'Unlock inside MySpace to view content.',
        isProtected: true,
        colorHex: null,
      };
    } else {
      pinnedPayload = {
        id: chosenNote.id,
        title: chosenNote.title || 'Untitled Note',
        excerpt:
          pinnedCfg?.showPreview === false
            ? 'Preview hidden by widget settings'
            : chosenNote.excerpt,
        isProtected: false,
        colorHex: chosenNote.colorHex,
      };
    }
  }

  const stickyCfg = configs.find((c) => c.kind === 'sticky_notes');
  const chosenSticky = stickyCfg?.boundItemId
    ? stickies.find((s) => s.id === stickyCfg.boundItemId)
    : stickies[0];

  const chkCfg = configs.find((c) => c.kind === 'checklist');
  const chosenChk = chkCfg?.boundItemId
    ? checklists.find((l) => l.id === chkCfg.boundItemId)
    : checklists[0];

  const dayOfYear = Math.floor(Date.now() / 86_400_000);
  const prompt = DAILY_PROMPTS[dayOfYear % DAILY_PROMPTS.length];

  return {
    updatedAt: Date.now(),
    configs,
    pinnedNote: pinnedPayload,
    stickyNote: chosenSticky
      ? {
          id: chosenSticky.id,
          title: chosenSticky.title || 'Sticky Note',
          content: chosenSticky.isChecklist
            ? chosenSticky.checklistRows
                .slice(0, 4)
                .map((r) => `${r.done ? '☑' : '☐'} ${r.text}`)
                .join('\n')
            : chosenSticky.content,
          colorHex: chosenSticky.colorHex,
        }
      : null,
    checklist: chosenChk
      ? {
          id: chosenChk.id,
          title: chosenChk.title,
          done: chosenChk.items.filter((i) => i.completed).length,
          total: chosenChk.items.length,
          items: chosenChk.items.slice(0, 4).map((i) => ({
            text: i.text,
            done: i.completed,
          })),
        }
      : null,
    upcomingEvents: events.map((e) => ({
      id: e.id,
      title: e.title,
      dateISO: e.occurrenceDateISO,
      timeStart: e.timeStart,
      colorHex: e.colorHex,
    })),
    dailyJournalPrompt: prompt,
  };
}

export async function syncNativeWidgets(): Promise<void> {
  try {
    const snapshot = await buildSanitizedWidgetSnapshot();
    if (WidgetBridge && (Platform.OS === 'android' || Platform.OS === 'ios')) {
      await WidgetBridge.updateWidgetSnapshot(JSON.stringify(snapshot));
      await WidgetBridge.refreshAllWidgets();
    }
  } catch {
    // Non-fatal in Expo Go / environments without compiled native widget bridge
  }
}
