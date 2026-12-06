# Tution.ly

Offline-first Android app for a private tuition teacher: students, anniversary-based monthly billing,
full/partial payments, automatic SMS from the phone's own SIM, two-layer device authentication,
PDF receipts, reports/CSV export and local backup. **No internet, accounts, cloud or analytics.**

- React Native 0.88.1 (CLI, New Architecture, Hermes) + TypeScript
- Native Android layer in Kotlin (`android/app/src/main/java/com/tutionly/core/`)
- SQLite (Android framework `SQLiteDatabase`, shared by the UI and background jobs)
- Min Android 10 (API 29), target API 36

## Build

Prerequisites: Node ≥ 22.11, JDK 17, Android SDK (platform 37, build-tools 37), NDK 27.1 (Gradle installs missing parts).

```bash
npm ci
./build-release.sh          # small signed APK to share → TutionLy.apk (≈10 MB)   (Windows: build-release.bat)
./build-debug.sh            # debug APK → TutionLy-debug.apk                       (Windows: build-debug.bat)
```

**Release APK (`TutionLy.apk`, ≈10 MB, arm64).** R8 removes unused Java/Kotlin code and resources (`minifyEnabled`,
`shrinkResources`; keep rules in `android/app/proguard-rules.pro`), native libraries and code are stored compressed
(`packaging { jniLibs/dex useLegacyPackaging true }`), and React Native's release native libraries are used. Measured:
debug 67.4 MB → plain release 37.5 MB → + R8 and compressed libraries 11.7 MB → + compressed code 10.0 MB.
The JS bundle stays uncompressed on purpose (Hermes memory-maps it; compressing it saves ~1 MB but slows app start).
Needs the release signing setup below.

The debug APK embeds the JS bundle and runs standalone (no Metro, no network). Default ABI is
`arm64-v8a` (all modern phones). For an x86_64 emulator: `ABIS=arm64-v8a,x86_64 ./build-debug.sh`.
Development with Metro/fast refresh: `cd android && ./gradlew installDebug -PdevSupport=true` then `npx react-native start`
(this variant re-adds the INTERNET permission for the dev server only).

### Install with ADB

```bash
adb devices
adb install -r TutionLy.apk
```

Or copy the APK to the phone and open it (allow "Install unknown apps" for your file manager).

## Licence (expiry) and renewal contact

Values live in `TutionLy/.env` (template: `.env.example`; `.env` is git-ignored) and are read **only at build time** by
`android/app/build.gradle` into `BuildConfig`. A missing/invalid date, or `INSTALL_BEFORE` after `APP_EXPIRY`, stops the build.
`-PenvFile=path` builds with another file (used for testing).

| Key | Meaning |
|---|---|
| `INSTALL_BEFORE` | first launch of an install must be on/before this date, otherwise blocked |
| `APP_EXPIRY` | usable up to and including this date |
| `MAIL_TO`, `MOBILE_NO` | renewal contact: "Contact Via Mail / WhatsApp / SMS" with a prefilled renewal request |

Checked natively (`License.kt`) on every start/resume and before every background billing/SMS run. Blocked states:
expired (latched for that expiry date even if the clock is moved back), installed too late, or phone clock more than 2 days
earlier than the latest time the app has seen (clears when the date is fixed). When blocked, only the contact buttons and
"Export backup" (phone-lock protected) are available; nothing else is mounted and no SMS is sent. A banner appears for the
last 15 days; About shows "Licensed until …". **Renewal:** edit `.env`, run `build-release`, send the APK — it installs over
the old one (same signing key; build number increases automatically) and all data is kept. This is a deterrent, not
tamper-proof DRM: a decompiled and re-signed APK cannot be installed over the existing app (its data stays locked away).

## Release signing

1. Generate a keystore once (keep it safe — losing it means you cannot update the app):
   ```bash
   keytool -genkeypair -v -storetype PKCS12 -keystore ~/tutionly-release.p12 -alias tutionly -keyalg RSA -keysize 4096 -validity 10000
   ```
2. Put the values in `~/.gradle/gradle.properties` (outside the repo) or environment variables — never commit them:
   ```properties
   TUTIONLY_STORE_FILE=/home/you/tutionly-release.p12
   TUTIONLY_STORE_PASSWORD=...
   TUTIONLY_KEY_ALIAS=tutionly
   TUTIONLY_KEY_PASSWORD=...
   ```
3. `./build-release.sh` (or `build-release.bat`) → `TutionLy.apk`
4. `adb install -r TutionLy.apk`

Back up the keystore file and its password (stored in `~/.gradle/gradle.properties`): every future update must be signed with it.

Debug and release builds use different signatures: uninstall one before installing the other (export a backup first).

## Tests

```bash
npx jest                                        # 70 TypeScript tests (real SQL on in-memory node:sqlite)
cd android && ./gradlew :app:testDebugUnitTest  # 17 Kotlin tests (billing engine, licence rules)
```

## Architecture

```
src/
  App.tsx                     boot: migrations → settings → app lock → navigation
  native/index.ts             typed wrappers for the Kotlin modules
  database/                   db adapter, migrations (schema owner), repositories (students, settings)
  services/
    BillingService.ts         reads cycles; triggers native generation (BillingEngine.kt)
    PaymentService.ts         atomic payments, corrections, voids, confirmation SMS queueing
    SMSService.ts             permissions, settings, history, retry/cancel
    FinancialPrivacyService.ts  FinancialPrivacyGuard (layer B) + useFinancialData
    AppLockService.ts         app open lock (layer A), background timeout, FLAG_SECURE
    ReportService.ts / ReceiptService.ts / BackupService.ts
  screens/ components/ navigation/ theme/ hooks/ utils/
android/app/src/main/java/com/tutionly/core/
  Db.kt DbModule.kt           shared SQLite + generic JS bridge (typed binding, atomic batches with row-count guards)
  BillingEngine.kt            the single cycle generator (UI + background)
  SmsEngine.kt                reminder planner, dispatcher, SIM selection, templates
  Background.kt               WorkManager worker, alarm, boot/time-zone receivers, send/delivery receivers, notifications
  AuthModule.kt               BiometricPrompt (BIOMETRIC_WEAK | DEVICE_CREDENTIAL)
  SystemModule.kt             FLAG_SECURE, date/time pickers, Storage Access Framework, sharing, settings shortcuts
  PdfModule.kt                PDF generation (android.graphics.pdf) and preview (PdfRenderer)
```

## Key behaviours

**Billing (anniversary).** Cycle *i* starts on the joining day, *i* months later; when a month is shorter the
date is clamped to its last day (31 Jan → 28/29 Feb → 31 Mar) and never drifts. Cycle end = next start − 1 day;
due date = next start. A cycle is created when its start date arrives (idempotent: `UNIQUE(student_id, cycle_index)`).
Paused students get no new cycles; on resume billing continues at the next anniversary after the resume date
(paused months are not charged). Fee changes apply to cycles created after the change. Overdue = not fully paid after the due date.

**Payments.** Each payment is its own row, linked to one cycle. Insert + balance recompute + SMS event happen in
one transaction with a guard that rejects overpaying a cycle. Corrections recompute the balance and
never send SMS; voids keep the audit record.

**Recording a payment (automatic allocation).** Enter only the amount — no cycle to choose. It clears dues oldest month
first, then pays the coming months in advance; the last month touched may be partly paid. The number of months fills in from
the amount (or enter months to get the amount), and a breakdown shows each month before saving. Example: ₹100/month, joined
01 Oct 2026, never paid: ₹300 → Oct, Nov, Dec cleared (paid up to 31 Dec 2026); ₹450 → also January, plus ₹50 towards February.
Future cycles are created early with the same anniversary dates. A payment spanning several months is stored as one row per month
sharing a `group_uid`, sends ONE confirmation SMS for the whole period (`{billing_period}`, `{months}`, `{status_line}` =
"Fees are paid up to … Balance of ₹… remains for …"), and is voided as a whole (only single-month payments can be corrected).
Months that have not started are not counted as outstanding. Paused students must be resumed first; at most 60 months ahead.

**SMS.** Sent natively with `SmsManager` (per-subscription for dual SIM via `SubscriptionManager`). Each message is a
row with a unique event key (`REM:<cycleId>`, `PAY:<paymentUid>`); a send is claimed atomically
(`PENDING → SENDING`) so restarts/retries can never double-send. Status becomes `SENT` only after Android
reports `RESULT_OK` for every part, `DELIVERED` only when a delivery report arrives. Submissions with no result
within 30 min become `FAILED` (never auto-resent; manual retry). Reminders are created only for cycles whose send
time is after automation was enabled, are re-timed when settings or the time zone change, are cancelled if the cycle
gets paid first (unless "remind when paid" is on), and expire if not sent within 3 days.

**Welcome SMS.** After a student is added, the app shows the exact message and recipient and asks "Send welcome SMS?"
(Not now / Send). It goes to the parent's number (the student's if there is no parent number), using the confirmation SIM,
at most once per student (`WEL:<studentId>`). The message can be edited in that dialog for this student; the template for all
students is edited in SMS settings → C (placeholders, preview, reset — same as the other templates). The prompt can be turned off there.

**Contacts.** "Pick student/parent from contacts" opens Android's own contact picker and pre-fills the name and number
(cleaned to 10 digits, e.g. `+91 98111-22233` → `9811122233`); both stay editable. No contacts permission is used: Android
only lets the app read the one contact picked.

**Scheduling.** WorkManager periodic job (15 min) = persistent safety net (survives process death, reboot, app
update); `AlarmManager.setAndAllowWhileIdle` for the next due SMS = timeliness; boot/package-replaced/time-zone
receivers re-arm both. No JS timers are involved. *Limitation:* Doze/battery optimisation may delay a reminder by
minutes–hours; the SMS centre warns and links to battery settings. Exact alarms were not used because they need the
`SCHEDULE_EXACT_ALARM`/`USE_EXACT_ALARM` special permissions and minute precision is not required.

**Security.** Layer A (app lock) and layer B (financial privacy lock) both call `BiometricPrompt` with
`BIOMETRIC_WEAK | DEVICE_CREDENTIAL` (PIN/pattern/password/fingerprint/face — whatever the phone offers; works on
API 29+). Nothing behind the app lock is mounted while locked. Financial values are never queried while locked
(`useFinancialData`), never passed in navigation params, masked without accessibility text, dropped from state on lock,
hidden immediately on backgrounding, and screens use `FLAG_SECURE` (blank app-switcher preview, no screenshots).
If the phone has no screen lock, the app opens with a warning (there is nothing to authenticate against).
System dialogs opened by the app (auth prompt, file picker, share sheet) do not count as leaving the app for up to 5 minutes.

## Permissions (final merged manifest of the release/debug APK)

| Permission | Why |
|---|---|
| `SEND_SMS` | reminders and payment confirmations from your SIM |
| `READ_PHONE_STATE` | list active SIMs for SIM 1 / SIM 2 selection |
| `RECEIVE_BOOT_COMPLETED` | re-arm scheduling after restart |
| `POST_NOTIFICATIONS` | "an SMS failed" notice (no names/amounts) |
| `USE_BIOMETRIC` | authentication |
| `USE_FINGERPRINT` | added by AndroidX Biometric (legacy alias) |
| `WAKE_LOCK`, `ACCESS_NETWORK_STATE`, `FOREGROUND_SERVICE` | added by AndroidX WorkManager (`ACCESS_NETWORK_STATE` only reads connectivity state; it cannot transmit) |
| `com.tutionly.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | AndroidX internal signature permission (this app only) |

`INTERNET` is removed (`tools:node="remove"`); only the opt-in `-PdevSupport=true` development build has it.
Android cloud backup is disabled (`allowBackup=false`, data-extraction rules exclude everything).

**Google Play note:** `SEND_SMS` is a restricted permission on Google Play (only default SMS apps or approved
exceptions). This app is intended for direct APK installation on your own phone.

## Backup & restore

JSON export via the Storage Access Framework (you choose the location). Import validates structure, references and
that every cycle's paid amount equals its payments, shows a preview, asks for confirmation and restores in one
transaction (all or nothing). Device security settings are never exported/overwritten; unsent messages from a backup
are never replayed. Both operations require the financial privacy lock.
