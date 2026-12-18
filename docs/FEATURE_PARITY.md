# MySpace V2 — Feature Parity Matrix (Mobile vs Desktop)

| Feature Area | Mobile (`src/` — Android) | Desktop (`desktop/` — Electron + Vite) | Shared Engine / Notes |
|---|---|---|---|
| **Offline-First SQLite** | `expo-sqlite` (`src/db/database.ts`, v6) | `sql.js` WASM persisted to `userData` (`desktop/src/desktopDb.ts`) | Schema-aligned tables & migrations |
| **Rich Text Notes & Folders** | Full block editor, explicit Read/Edit toggle (`NoteEditorScreen.tsx`) | Multi-column list + block/paragraph editor + folder filters (`desktop/src/App.tsx`) | Preserves `createdAt` separately from `updatedAt` |
| **13-Mode Notes Sorting & Pinned-First** | Supported (`updated`, `created`, `alpha`, `manual`, `priority`, etc.) | Supported (sort controls + manual/pin ordering) | Shared `SortOrder` union in `src/types/models.ts` |
| **Checklists & Search** | Full checklist search/filter/sort + `FlashList` (`ChecklistsScreen.tsx`) | Checklist creation, item toggle, search/filter (`desktopRepo.ts`) | `mergeChecklistItems` sync merge |
| **Journal, Memories, Stories, Gratitude** | Dedicated views & daily prompts (`JournalMemoriesScreen.tsx`, `GratitudeScreen.tsx`) | Accessible sections & quick capture window (`desktop/src/App.tsx`) | Syncs via `sync_ops` |
| **Saved Links & Rich Previews** | URL detection, OG metadata + local thumbnail cache (`linksRepo.ts`, `LinksScreen.tsx`) | Saved links collection with search & fallback cards | Respects offline/privacy settings |
| **Calendar Events, Recurrence & Birthdays** | Date detail drawer, 9 event types, intervals/weekdays, local notifications, birthdays | Calendar month grid, event creation, birthday indicators, desktop notifications | Syncs `calendar_events` & `birthdays` |
| **Audio Notes Library & Player** | Recorder, pause/resume, draft recovery, seekable player (`AudioNotesScreen.tsx`) | Audio section + Web Audio capture/playback + `saveAudioFile` IPC | Keeps raw audio files intact |
| **Voice Typing (Hindi / English / Hinglish)** | Native `MySpaceSpeechModule.kt` + `VoiceTypingModal.tsx` (omitted in Vault) | Web Speech API integration when available offline/OS-supported | Uses `voiceToText.ts` Devanagari/Roman logic |
| **Credentials Vault & Auth** | PBKDF2 + AES-GCM, BiometricPrompt + AutofillService (`VaultScreen.tsx`) | Windows Hello prompt + passphrase fallback + AES-GCM (`VaultPanel.tsx`) | Vault secrets never synced unless explicit E2E opt-in |
| **Personalisation & Studio** | Live MySpace Studio presets, section order, hide/show (`StudioScreen.tsx`) | Collapsible sidebar, multi-pane workspace, Studio layout presets & themes | 8 Studio presets supported |
| **Settings Organisation** | 15 categorized screens + global search (`SettingsScreen.tsx`) | Integrated categorized preferences panel | Non-technical consumer wording |
| **Quick Access & Widgets** | 12 Android Home Screen Widgets (`QuickAdd`, interactive `Checklist`, `SavedLinks`, etc.) | System tray, global Ctrl+Shift+N quick capture window & keyboard shortcuts | Native platform quick entry on both |
| **Hybrid P2P + Drive Sync** | QR/deep-link pairing, LAN discovery (`MySpaceWifiSyncModule.kt`), `WorkManager` Drive sync | Embedded LAN HTTP+UDP server (`syncServer.cjs`), QR display, Google OAuth PKCE | Shared `src/sync/*` cryptography & conflict resolver |
