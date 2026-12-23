n# MySpace Notes | Production audit, repairs and desktop redesign

Gemini Helium, work directly in the existing MySpace Notes repository as the engineer responsible for the Android/mobile and Windows desktop releases. Inspect any other shipping clients in this project too. Approach the product as a daily user, a desktop interaction designer, a mobile engineer, a data reliability engineer and a release tester.

**My request is to diagnose, fix and verify both apps. Give me the complete list of problems you found, including minor glitches and everything you fixed during this run.** Start with mobile-to-desktop connection reliability and desktop usability. Continue through the rest of both products. A successful build alone cannot establish that a workflow works.

The experience I want is simple. I can pair my phone and PC once, write offline on either device, reconnect later and confidently find my work on both. I can tell when something needs my attention and exactly what to do. On Windows I can write, search and organise quickly using a mouse or keyboard. On a phone I can capture a thought one-handed. Everyday interactions stay smooth even while sync, recording or transcription is active.

## 1. Operating rules

- Read project instructions, inspect the working tree, identify app roots, versions, framework, databases, native bridges, deployment targets, build scripts, tests and release paths. Trace which code is actually shipped. Check for differences between debug builds, packaged apps and the build users download.
- Record the starting revision and pre-existing changes. Preserve my work. Use isolated profiles, synthetic notes, disposable test accounts and temporary directories. Never reset my working tree, clear a live database, disconnect my real devices or use my private notes to test. Do not publish builds, push changes or alter production services without separate authorisation.
- Keep MySpace offline-first and usable without sign-in. Preserve notes, credentials, encryption keys, PIN/biometric access, attachments, dates, identities, links, sort order, themes, layouts and existing pairings. Use tested migrations, recovery checks and a rollback plan for any change to stored data or the sync protocol.
- You may substantially redesign desktop screens and change poor workflows when evidence supports it. Retain the product's identity, useful functionality and my explicit preferences below. Improve the mobile interface wherever needed. Avoid unrelated feature expansion, framework swaps and unnecessary rewrites.
- Reproduce before modifying when possible. Capture evidence before it disappears. Keep fixes reviewable and grouped by cause. For each fix rerun the original failure, an adjacent workflow and a regression test. Inspect the final diff for accidental changes.
- Send me the first prioritised list as soon as you have evidence. Continue implementing in the same run without waiting for me to approve routine decisions. If a device, credential or OS is unavailable, keep working on independent tasks. Record the exact remaining check and the smallest prerequisite.
- Preserve a short progress log with completed areas, remaining areas, issue IDs and next tests. If context becomes limited, resume from that record. Never discard findings to shorten the final answer.

## 2. Create the problem register before fixing anything

Create `audit/ISSUES.md` and a matching sortable `audit/issues.csv` from the same records. Start empty and add findings as you inspect. Keep the original evidence after a fix. Log user reports separately until corroborated. Give every distinct problem a stable ID such as MS-001. Link symptoms sharing the same cause, and count them consistently.

For each issue include the following.

| Field | Required detail |
|---|---|
| Identification | ID, plain-language title, severity, affected platform, build and screen |
| Impact | Who is affected, how often, and what the user loses or cannot do |
| Evidence | Reproduction steps, expected and observed behaviour, redacted screenshot, trace, test or source reference |
| Diagnosis | Confirmed cause or outstanding hypothesis, relevant file path and function, starting revision and line number where useful |
| Repair | Specific code or design change, changed files, migration or compatibility implications |
| Verification | Test name or exact steps, device/OS, before and after result, status and remaining risk |

Use separate labels for **evidence** (reproduced, established from code, visible in screenshot, reported only, hypothesis) and **resolution** (open, fixed and verified, implemented awaiting verification, blocked, unable to reproduce, by design with rationale). A screenshot proves only what is visible. A plausible cause is a hypothesis until supported. A proposed enhancement is not a defect. Keep all three distinguishable.

- **P0** covers lost or corrupted data, privacy exposure, unrecoverable lockout and comparable release blockers.
- **P1** covers broken core tasks, failed pairing or sync, frequent crashes, unsaved recordings and unusable desktop workflows.
- **P2** covers significant friction, performance regressions, layout failures and accessibility gaps with a workaround.
- **P3** covers small interaction, spacing, wording, alignment and visual consistency defects.

Assign severity by demonstrated impact. Fix any immediate data risk first. Then address connection failures and desktop workflows before secondary polish. Record minor issues even when larger ones exist. Never invent issues to reach a target count.

## 3. Reproduce the reported phone-to-PC failure first

The supplied mobile screenshot is from **Sync & Connected Devices**. It shows “Sync Needs Attention” alongside a very recent successful sync and attempt, zero queued changes, one nearby device and a generic failure. The **Pair with Desktop Device** sheet shows a long pairing URI in an editable field, a keyboard, “Paste Clipboard” and “Confirm & Trust”. It directs the user to an external camera or manual paste.

These observations do not establish which operation failed. A previous success, an empty outbound queue and a later failed inbound request can coexist. Do not assume the nearby device is trusted, the PC is reachable, the queue represents both directions or Drive was the cause. Never copy the actual URI, device details, keys or clipboard contents from the screenshot into tests, logs or reports. Generate fresh test sessions.

### Trace both ends of one attempt

1. Use a Windows release build and a mobile release build with fresh test profiles, then repeat with upgraded profiles. Record versions, sync mode, available transports, permissions and initial data. Make a simple note on each device before pairing.
2. Follow the Windows action that creates a pairing session through QR rendering, discovery, scan or deep link, validation, confirmation on both devices, persistent trust, connection, initial exchange, database commit, acknowledgement and UI refresh. Identify the first step at which the two clients disagree.
3. Correlate both clients with a random diagnostic ID, stage, direction, transport, duration, result and safe error category. Trace errors from the underlying system call to the text displayed. Keep note text, audio, tokens, keys, pairing links and identifying network details out of reports. Make detailed diagnostics optional and easy to turn off.
4. Compare protocol versions, pairing-link generation and parsing on both platforms. Test fresh synthetic links with encoded plus signs, padding, Unicode device names, spaces, copied whitespace, invalid fields and expired sessions. Check for accidental double decoding, swallowed deep links, cold-start races and duplicate handling. Verify installed Windows and Android app registrations.
5. Check discovery separately from reachability. Inspect interface selection, advertised addresses, listener lifetime, ports, local network permissions, private-network firewall behaviour, IPv4/IPv6, hotspot and guest network isolation, VPNs, multiple network adapters, sleep/wake and stale addresses. Use controlled test peers only. Never recommend disabling the firewall or opening an unauthenticated service.
6. Verify that the existing public-key pairing design uses established security libraries, confirms the intended peer, expires unused sessions, persists trust securely on both sides and rejects unknown or revoked devices. Test cancellation and interrupted confirmation with controlled fixtures. Never silently trust a device merely because it is on the same Wi-Fi or Google account.
7. Close both apps, relaunch in either order, change Wi-Fi, sleep and resume Windows, then sync again without rescanning. Distinguish a temporarily unavailable trusted device from a lost pairing. Repair stale sessions without erasing local work or repeatedly duplicating devices.

### Make pairing understandable

- On Windows provide a clear **Pair phone** action, a scannable QR with expiry, short instructions and a safe way to refresh or cancel. On mobile make **Scan desktop QR** the primary action. Provide a labelled paste fallback and usable camera-denied recovery. Keep external deep links working.
- Parse valid input into a human-readable device review with name, platform and verification instructions. Keep protocol data out of the main interface. Reading the clipboard requires a deliberate action. Validate before enabling confirmation. Avoid inventing a short code that bypasses authentication.
- Show actionable states for finding a device, awaiting approval, paired but offline, connecting, transferring, up to date and failed. Separate pairing success from the first completed sync. Preserve previously trusted devices when a new pairing is cancelled.
- Keep the default status compact. Show which device or transport needs attention, the last completed exchange, what remains pending and one appropriate next action. Put timestamps, per-transport detail and redacted diagnostics behind Details. Explain a zero local queue without implying the remote database has been checked.
- Example only when confirmed by the actual state — “PC paired. Waiting for approval on Windows.” Or “Wi-Fi sync finished. Reconnect Google Drive to upload 2 changes.” Avoid a generic restart instruction. Verify that pressing Retry resumes the failed step without duplicating work.

## 4. Prove that both devices converge safely

Check the actual implementation of all four user choices. Use one consistent set of merge and deduplication rules across transports. Keep independent backups and restore separate from ongoing sync. Do not introduce a dedicated backend.

| Mode | Required checks |
|---|---|
| Off | Create, edit, attach, record, search, restart and recover offline. Confirm background sync workers stop and no data travels via either sync transport. Keep explicit backup settings independent. |
| Local Wi-Fi only | Pair once, exchange changes both ways without internet, reconnect automatically across restarts and address changes. Verify Drive sync stays inactive. |
| Google Drive only | Use authorised test accounts and the intended OAuth app configuration. Check both clients access the same encrypted appDataFolder data, key enrolment, launch/resume sync, token renewal, wrong account, disconnected account, quota errors and retries. No LAN peer required. |
| Hybrid | Prefer a reachable trusted local peer. Deliver missing changes through Drive as needed, including to a third device that never shared the LAN. Repeated delivery over either route produces one result. Show partial success accurately. |

Trace a single edit through local save, durable pending work, transfer, merge, commit, acknowledgement and rendered result. Check stable record and operation IDs, transaction boundaries, per-peer and per-transport progress, retries, ordering, cancellation, duplicate workers, stale snapshots, safe compaction, deletion markers and migration of older records. Never treat delivery to one peer as proof all other destinations received it.

Run these scenarios against isolated data. Check the persisted state on both devices after restart, including counts, content, relationships and attachment integrity. Compare logical user data, excluding local-only settings. Record actual results per mode.

1. Create a rich note with Hindi and English text, an image, a PDF and a checklist on the phone. Open it on Windows, edit the middle paragraph and reorder items. Verify the phone receives exactly those changes.
2. Edit different fields offline, then the same paragraph on both devices. Test different wall clocks. Preserve both versions whenever automatic merging is unsafe. Show a usable conflict-resolution path. Repeat after a second sync.
3. Delete on one client while editing on the other. Test trash, restore, permanent deletion and an old client reconnecting after extended absence. Prevent silent loss or unwanted resurrection.
4. Interrupt a large upload, terminate after data was applied but before acknowledgement, retry repeatedly, receive changes out of order and switch modes mid-transfer. Check for duplicates, stuck queues, broken files and incorrect success badges.
5. Change network during sync, revoke access, sign out and switch accounts. Verify old pending work cannot cross account or workspace boundaries. Verify key recovery and the limits of revocation without promising remote deletion of offline copies.
6. Test launch, resume, network recovery, manual sync, rapid repeated Sync Now clicks and the selected background schedule. Verify actual worker registration and execution in packaged builds, including delayed background work and Windows sleep. Show requested and actual run times separately.
7. Test a fresh client joining an existing populated library. Reconcile existing local records safely. Test an older compatible client and an unsupported protocol version. A migration or incompatible peer must never silently replace a populated library with an empty one.

## 5. Treat Windows as a first-class desktop application

Use the installed Windows build. Before redesigning, capture the actual app at narrow, typical laptop and maximised sizes. Identify what makes each task slow, confusing or awkward. Grade desktop parity by completed tasks. A visible control with a missing handler counts as broken.

### Build a coherent workspace

- Evaluate a collapsible navigation sidebar, searchable and sortable list, flexible editor and optional details panel. Use the panes that suit the current task. At narrow widths collapse secondary panes in a predictable order and offer a clear way back. Avoid a stretched phone screen, giant cards, floating controls covering content and wasted margins.
- Keep the active location, selected note, editing state and save state clear. Separate navigation, list actions, note actions and app settings. Put secondary actions in contextual menus. Let writing take most of the available space with a comfortable line length and a distraction-free option.
- Use consistent typography, spacing, icon weights, focus rings, subtle selection states and restrained colour. Respect existing warm ivory and amber styling, dark mode, custom themes and accessible contrast. Remove decorative clutter, redundant headings, excessive panels and gratuitous animation. Make dense information easy to scan.
- Restore pane widths, window bounds, selected item and scroll position where appropriate. Handle a disconnected second monitor, maximising/restoring, very long titles, large fonts and display changes. Keep the focused control visible and the app recoverable.
- Check mouse, touchpad, keyboard-only and assistive technology paths. Provide predictable tab order, visible focus, hover, right-click menus, tooltips, multi-selection with Shift/Ctrl, drag and drop, proper scroll ownership and accessible alternatives. Escape dismisses the topmost temporary surface. Restore focus on close. Shortcuts must respect the active editor and never delete a note while editing text.
- Test create, find, edit, switch, archive, undo and restore without a mouse. Verify shortcut hints match real actions. Check IME composition, Hindi input, spellcheck, clipboard formatting, links, image paste, file drops, text selection and undo history.
- Verify native title bar and window controls, close versus tray behaviour if present, single-instance activation, deep-link routing, file pickers, microphone access, notifications, local storage paths and clean shutdown during pending work. Test real release behaviour after an update.

### Test real sizes

Use available Windows displays or equivalent test configurations. Cover 1280×720, 1366×768, 1920×1080, a large monitor, half-window snap and the smallest supported window. Exercise 100%, 125%, 150% and 200% scale where practical. Move between monitors of different scale. Check clipping, pointer alignment, blurry assets, overflow, broken dialogs, unreachable menus, keyboard focus and unexpected reflow. Label simulated tests clearly.

For mobile cover small and large phones, a tablet where supported, portrait and landscape, keyboard open, safe areas, larger system text, dark mode, gesture navigation and one-handed use. Capture matching before/after images for changed workflows using synthetic content.

## 6. Audit every product area, from tiny interactions to complete workflows

Create `audit/COVERAGE.md` from the routes, menus, native entry points, settings and actions actually found in source and running builds. Include missing entry points, disabled release flags, duplicate implementations and unreachable controls. Compare mobile and Windows side by side. Give every feature a status and issue IDs, including platform-specific equivalents, genuinely unsupported features and untested paths.

For each relevant screen test empty, populated, loading, offline, denied permission, error, long content and recovery states. Follow each action through UI, validation, storage, restart, sync and the receiving UI where applicable. Check double clicks, rapid taps, stale data, back navigation, accidental actions, misleading confirmations, delayed updates, truncation, hit targets and undo. Look for problems beyond this list.

| Area | Required product behaviour and regression checks |
|---|---|
| Home and navigation | **Show All / Show Less belongs only to the top Quick Shortcuts group.** Preserve its order and remembered state. Remove the unwanted Home checklist expander and other added section expanders. Preserve direct navigation to full lists. Test Back, deep links and restored routes. |
| Checklists | Keep search, a compact filter/sort action and quick item entry. Put Personal/Work/Study and All/Active/Completed inside menus. Eliminate permanent sorting and priority rows. Distinguish sorting lists from sorting items. Test finding a list by an item, fast add, voice entry, checking, editing, progress, manual order, clear completed, undo and persistence. |
| Notes and writing | Existing notes open safely for reading according to preferences. Explicit Edit and Done, no double-tap delay or accidental writing while scrolling. Test formatting, cursor, selection, autosave, long drafts, rapid note switches, force-close recovery, undo, duplicate, share, per-note wallpaper, title-only previews and theme overrides. |
| Organisation | Check pins, favourites, colours, tags, folders, collections, global search, filters, saved sorts, batch select, select all scope, archive, trash and restore. Creation order stays stable after edits. Manual ordering survives restart and sync. |
| Journal and personal spaces | Verify journal, memories, gratitude, stories, sticky notes and custom categories are reachable, editable, searchable and correctly linked to dates. Preserve distinct entry types. |
| Audio notes | Reproduce the previously reported local-save failure. Follow permission, record, pause, stop, file finalisation, durable file storage, database commit and library refresh. Save with an automatic title and no mandatory tags or text. Record offline, restart, play, seek, rename and share real audio. Simulate low storage and a failed commit. Retain recoverable recordings and retry without duplicates. Sync failure must not block local saving. |
| Voice typing | A discoverable microphone in relevant editing fields on both clients. Dictate directly into notes, journal, memories, stories, gratitude, sticky notes, list items and event descriptions. Test Hindi in Devanagari and Indian English, with mixed speech where supported. Verify insertion at the cursor, no repeated partials, cancel, undo, permissions, missing models, offline mode and latency. Keep recording separate. Require consent before online transcription. |
| Links, attachments and sharing | Save important URLs offline, preview title/domain/image when available, cache, refresh, handle errors and respect preview privacy settings. Test image/PDF/audio imports, renamed files, missing files, large files, text/image export and protected-note sharing controls. |
| Calendar and widgets | Tap any date to add an event, birthday or reminder. Test recurrence, timezone changes, snooze, editing and cancellation. Verify real notifications. Every mobile widget action must reach the correct destination on cold and warm launch, including after resize, reboot or deletion. Test desktop equivalents. |
| Settings and personalisation | Keep settings grouped and searchable. Check live layout editing, drag handles, resize, preview, apply, cancel, reset and relaunch. Layout editing stays separate from scrolling. Device-specific preferences must remain usable across different screen sizes. |
| Privacy, vault and recovery | Check locked and hidden notes, private folders, credential vault, idle/background locks, PIN and platform authentication, encrypted backups and restore. Verify privacy across searches, thumbnails, notifications, recent items, widgets, logs, exports and synced copies. Keep vault sync explicitly opt-in and protected. Use dummy credentials only. |

## 7. Inspect the implementation beneath the screens

Follow data and control flow across the whole project. Inspect the actual release configuration, schema history, storage layer, view state, background workers, platform integration and error reporting. Look for incomplete TODO paths, stubbed successes, swallowed exceptions, incorrect feature flags, stale subscriptions, double registration on resume, confused local and cloud success states, missing cancellation, unsafe shutdown, leaks and duplicated code that behaves differently across clients.

Review migrations from the last distributed version using disposable copies. Verify older records with missing optional fields, first-run initialisation, interrupted upgrades, backup integrity, restore into a clean profile, low disk space, duplicate writes and concurrent edits. Check files and database references remain consistent after interruption. Do not use destructive reinitialisation as a repair.

Review defensive controls in this project's code and authorised local test fixtures. Check secrets handling, secure storage, permissions, sensitive data in errors, safe URL opening and preview requests, attachment import boundaries, desktop bridge permissions where relevant, update integrity, dependency compatibility and release configuration. Use established platform facilities. Do not weaken validation, encryption or OS protections to make pairing or packaging pass. Redact private material from all saved evidence.

## 8. Measure smoothness in release builds

**Responsiveness is the highest UX priority on both platforms.** Capture a baseline before changes, then repeat the same tasks on the same hardware and comparable datasets. Use an empty library, a realistic daily library and a stress fixture of about 10,000 notes, thousands of list items, long rich documents, mixed Hindi/English text and large attachments. Keep test data isolated.

- Record device, OS, build, scale, refresh rate, dataset size, repetitions and measurement method. Measure cold and warm launch to usable editor, input-to-paint latency, note switching, search-to-results, scroll frame times, dropped frames, resize responsiveness, save duration, sync convergence, memory after repeated navigation and idle CPU. Include median and p95 when the sample supports them. Report unmeasured metrics explicitly.
- Aim for smooth 60 Hz scrolling on supported mid-range hardware and match higher refresh rates where possible. Use the actual display frame budget. As initial targets, aim for visible feedback within 100 ms and indexed local search within 200 ms at p95 under the stated fixture. Treat these as targets to measure, never as achieved results without evidence.
- Profile typing during sync, switching notes while autosave runs, filtering a long list while thumbnails load and resizing the desktop during audio processing. Look for dropped characters, cursor jumps, lost selection, focus theft, blocked navigation and repeated layout work.
- Fix measured causes. Consider narrower state updates, indexed queries, virtualised lists, bounded caches, thumbnails, off-thread processing, incremental rendering and queued writes with safe flush on lifecycle changes. Do not delay input or risk data loss to improve a benchmark. Rerun the same measurements and report regressions honestly.

## 9. Repair, test and package

1. Pair each important defect with a failing regression test or a reproducible manual case before the repair. Add unit tests for state transitions, sorting, URI handling and conflict rules. Add integration tests for storage, migrations, transfers and retries. Exercise two isolated clients for cross-device flows. Test actual native behaviour on real supported devices when available.
2. Run the project's formatter checks, static analysis, type checks, unit, integration, UI, accessibility and release-build checks as applicable. Record commands, exit results, skipped cases and existing versus introduced failures. Do not remove assertions, suppress errors or replace real integrations with mocks to obtain a pass.
3. Reinspect affected screens in the running release build, including one size smaller and one larger. Verify fixes survive restart and updates. Rerun representative unrelated core workflows. Check for newly introduced defects and repair them in the same run.
4. Preserve established app IDs, storage paths, signing identity and upgrade compatibility. Build the supported mobile release artifact and a genuine versioned **MySpace-Setup-<version>-x64.exe** using the existing Windows stack. Make the installer the primary Windows asset in release configuration. A ZIP can be optional. Check fresh installation, first launch, upgrades over the previous version including the previous ZIP-based setup, shortcuts, protocol registration, uninstall and reinstall with test data preserved.
5. Verify the installer and the build it launches correspond to the reviewed revision. Report actual artifact paths, sizes, checksums and signing status. If Windows, signing credentials or release tooling are unavailable, provide the exact build steps and report the gap. Never claim a generated or signed installer without inspecting it. Prepare for release without publishing externally.

## 10. Return the full findings and a release decision

Deliver the changes in the repository. Save readable reports with relative links to redacted evidence. Keep reports useful to the owner and reproducible by another engineer.

- **audit/ISSUES.md** and **audit/issues.csv** — complete problem register, sorted by severity and platform, including every fixed, open, blocked and unconfirmed item. Keep product suggestions separate. Reconcile totals across both files and the summary.
- **audit/COVERAGE.md** — mobile versus Windows feature and test matrix, including failed, untested and unavailable flows. Identify missing parity and why.
- **audit/SYNC.md** — the exact failure path on each device, evidence for the first failing stage, cause of the confusing status, fixes, a two-client test matrix for every mode and outstanding verification. If the original failure remains uncertain, say which facts are known and which trace is still needed.
- **audit/DESKTOP.md** — before/after comparisons of actual screens and workflows. Explain what changed for the user, why it helps, keyboard and accessibility behaviour, and test results across window sizes.
- **audit/VERIFICATION.md** — test commands and results, measured performance before and after, remaining risks, upgrade and recovery checks, build outputs and release limitations.

### Required final response to me

Start with a plain-language answer to **“Why was my phone unable to connect or sync with my PC, and what proves it works now?”** If this could not be proven, say so immediately. Explain whether the failure was in discovery, approval, saved trust, connection, Drive, merging, persistence, display or a combination.

Then give me the following in order.

1. **Release verdict for mobile, Windows and cross-device sync separately** — Ready, Conditional or Hold, with reasons. Hold affected releases for unresolved critical issues, material data risk, broken core workflows or missing essential verification.
2. **Complete findings** — counts by priority, platform and status plus a concise table with ID, problem, user impact, cause, action taken and verification. Include the full register as accessible files if it exceeds the response limit. Do not omit tiny issues or previously fixed findings.
3. **What changed on desktop and mobile** — short before/after descriptions of the most important everyday tasks, with screenshots where available.
4. **What was actually tested** — builds, devices, two-way sync outcomes, performance measurements, failed and skipped cases. Distinguish real-device tests from simulations and code review.
5. **Remaining actions and builds** — unresolved risks with IDs, specific next tests, owner-only prerequisites and exact artifact locations. Include a short, safe acceptance walkthrough using test notes that I can perform on my phone and PC.

Begin by identifying the actual codebase and builds. Start the register, capture the baseline, reproduce the connection issue, then continue through fixes and verification. Do not stop after writing a plan or a diagnosis.
