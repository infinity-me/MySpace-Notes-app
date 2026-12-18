# MySpace V2 — Build, Configuration & Platform Requirements

## 1. Repository Layout
- **Mobile Application (Expo / React Native Android)**: root (`src/`, `assets/`, `plugins/`, `android/`)
- **Shared Cross-Platform Domain & Sync Engine**: `src/types/models.ts`, `src/sync/` (`hlc.ts`, `deviceIdentity.ts`, `conflictResolver.ts`, `opLog.ts`)
- **Desktop Application (Electron + Vite + React + sql.js WASM)**: `desktop/`
- **Documentation**: `docs/`

## 2. Mobile Build & Native Plugin Pipeline
1. **Sync Native Kotlin Modules & Android Widgets** from `plugins/withVellumWidgets.js` + `plugins/nativeModulesTemplates.js` into `android/`:
   ```bash
   node -e "const path = require('path'); require('./plugins/withVellumWidgets').applyAndroidWidgetsAndNatives(process.cwd(), path.join(process.cwd(), 'android'));"
   ```
2. **TypeScript Check & Jest Regression/Benchmark Suite**:
   ```bash
   npx tsc --noEmit && npx jest --runInBand
   ```
   Verified result: 0 TypeScript errors; **10 passed / 10 total suites**, **48 passed / 48 total tests**.
3. **Android Release APK Build**:
   ```bash
   cd android && .\gradlew.bat app:assembleRelease
   ```
   Verified output artifact: `android/app/build/outputs/apk/release/app-release.apk` (`116,903,000` bytes universal APK across `arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`).
   > Note: Google Play App Bundle (`.aab`) splits or per-ABI APK splits can be used to distribute smaller single-ABI binaries (~30–40 MB per architecture).

## 3. Desktop Edition (`desktop/`)
1. **Install dependencies** (already completed in workspace):
   ```bash
   cd desktop && npm install
   ```
2. **Typecheck & Production Bundle**:
   ```bash
   cd desktop && npm run build
   ```
   Verified result: `tsc --noEmit && vite build` exited with code 0 (`1831 modules transformed`, output under `desktop/dist/`).
3. **Run Desktop Window Locally**:
   ```bash
   cd desktop && npm run dev
   # in a second terminal:
   cd desktop && npm run electron:start
   ```

## 4. Platform-Specific Configurations & Permissions
### Google Drive OAuth (PKCE + `appDataFolder`)
- No backend server or confidential client secret is embedded in the mobile or desktop apps.
- Configure your Google Cloud project public OAuth Client IDs in `app.json` under `expo.extra`:
  - `googleAndroidClientId`: Android OAuth 2.0 Client ID (using the package `com.vellum.app` and your release signing SHA-1 certificate). The reversed scheme redirect (`com.googleusercontent.apps.<id>:/oauth2redirect`) is registered automatically by `plugins/withVellumWidgets.js`.
  - `googleWebClientId`: Desktop/Web PKCE client ID (no client secret needed) entered when connecting Google Drive on Desktop.
- Both clients must belong to the same Google Cloud Project so both mobile and desktop read/write the same hidden `drive.appdata` (`appDataFolder`) space.

### Android Permissions Declared (`app.json` & `android/app/src/main/AndroidManifest.xml`)
- `USE_BIOMETRIC`, `USE_FINGERPRINT` — Hardware capability detection (`MySpaceBiometricDeviceModule.kt`) and biometric prompt unlock.
- `BIND_AUTOFILL_SERVICE` (`MySpaceAutofillService`) — Native OS credential fill & save prompts (no Accessibility Service keylogging).
- `RECORD_AUDIO` — Audio Notes recording and native `RecognitionService` voice typing (`MySpaceSpeechModule.kt`).
- `CAMERA` — Photo attachments in Notes/Memories/Birthdays.
- `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED` — Local reminders, birthday alerts, and WorkManager rescheduling after reboot.
- `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE` — LAN peer discovery (`MySpaceWifiSyncModule.kt` UDP port `48929`), link preview fetches, and optional Google Drive sync.

## 5. Remaining Environment Limitations
- **Physical Android USB Verification in Current Run**: `adb devices` reported zero attached USB devices in the build environment at verification time, so real-device UI installation, hardware camera barcode scan, and OEM battery-killer validation require installing `android/app/build/outputs/apk/release/app-release.apk` onto a physical handset.
- **OS Notification Timing**: Periodic Android `WorkManager` intervals (15m / 1h / 6h / 12h / daily / weekly) are minimum requested intervals; Android Doze and vendor power management control actual background wake windows.
- **Offline Speech Packs**: On-device speech recognition accuracy for Hindi/English/Hinglish depends on the Android device's installed speech pack / `RecognitionService`; voice typing falls back gracefully with informative prompts when unavailable.
