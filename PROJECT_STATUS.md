# PROJECT_STATUS — Tution.ly

_Last updated: 2026-12-06 (release build: 67.4 MB → 10 MB)_

## Phase status
| Phase | Status |
|---|---|
| 1. Project setup (RN 0.88.1 CLI + TS, Kotlin, minSdk 29, no INTERNET) | Done |
| 2. Database (SQLite, migrations, repositories) | Done |
| 3. Students (CRUD, search/filter/sort, archive/pause) | Done, emulator-tested (add/list) |
| 4. Billing (anniversary cycles, clamping, pause/resume, no duplicates) | Done, unit-tested (JUnit + Jest) |
| 5. Payments (full/partial, overpayment guard, correct/void, receipts) | Done, emulator-tested |
| 13. Licence from .env (INSTALL_BEFORE / APP_EXPIRY, clock-rollback guard), Contact Via Mail/WhatsApp/SMS, {center_name} in all templates | Done, emulator-tested |
| 12. Automatic payment allocation: amount only, oldest due month first, extra pays ahead; no cycle picker | Done, emulator-tested |
| 6. SMS (reminders + confirmations, dual SIM, history/retry, native scheduling) | Done; confirmation SMS emulator-tested SENT → DELIVERED (3 parts) |
| 7. Security (app lock + financial privacy lock, FLAG_SECURE) | Done, emulator-tested with device PIN |
| 8. Calendar, reports (CSV/PDF), backup/restore (SAF) | Done; PDF save + backup export emulator-tested |
| 9. Build scripts, README, APK | Done; release APK 10 MB (R8 + compressed), emulator-tested |
| 10. Contact picker (student/parent) + welcome SMS after adding a student | Done, emulator-tested (welcome SMS DELIVERED) |
| 11. Advance payments (months ↔ amount, one SMS for the period), welcome message editable before sending, "Developed by Pritam Das" | Done, emulator-tested |

## Architecture (short)
UI/logic in TypeScript (`src/`). Kotlin (`android/app/src/main/java/com/tutionly/core/`) owns SQLite access, the single
billing generator, SMS planning/dispatch, WorkManager + AlarmManager + boot receivers, BiometricPrompt, SAF, PDF.
Background jobs run without JS. See README for details.

## Tests (last run 2026-12-04)
- Jest: 6 suites, **70/70 passed** (billing, payments incl. advance + migration v3, students, sms incl. welcome + migration v2, backup, security).
- JUnit: `BillingMathTest` **12/12**, `LicenseMathTest` **5/5** passed.
- `tsc --noEmit`: clean.
- Emulator E2E (API 37 x86_64, QA build): app lock, financial unlock, add student, cycle generation, overpayment
  rejected, partial + full payment, void, PDF preview + SAF save, permissions flow, confirmation SMS SENT/DELIVERED,
  live status refresh, reports, calendar, backup export (verified no PIN/keys in file), dark/light theme;
  upgrade v1→v2 DB with existing data, contact picker pre-fill + edit, welcome SMS confirm → DELIVERED;
  upgrade v2→v3, advance ₹10,000 @ ₹2,000 → 5 months 04 Dec 2026 – 03 May 2027 with one SMS DELIVERED,
  advance ₹2,300 @ ₹1,500 → 1 month + ₹700 left on the next month, edited welcome text sent as edited;
  ₹100/month joined 01 Oct 2026: ₹450 → Oct–Jan PAID + ₹50 on Feb (PARTIAL), breakdown preview, months auto = 4.

## Not verified
- Anything on a physical phone (real SIM sending, dual-SIM selection, fingerprint/face, OEM battery killers).
- Scheduled reminder SMS firing at its due time on a device (logic unit-tested; not observed end-to-end).
- Backup restore via UI (logic covered by Jest).

## Known issues / limitations
- Doze/battery optimisation can delay reminders (no exact alarms by design).
- Voiding an advance payment keeps the future cycles it created (now unpaid); they bill normally when their month starts.
- Debug APK ≈ 69 MB (`TutionLy-debug.apk`); the shared release APK is ≈10 MB.
- Release and debug builds have different signatures: switching needs an uninstall (export a backup first).
- `SEND_SMS` is restricted on Google Play — intended for sideloading.

## Build
- `./build-debug.sh` / `build-debug.bat` → `TutionLy-debug.apk` in the project folder (built 2026-12-04, arm64-v8a).
- `./build-release.sh` / `build-release.bat` → `TutionLy.apk` (built 2026-12-06, 10.0 MB, arm64, signed with the private release key
  kept outside the project). Release build emulator-tested (x86_64): app lock, add student, welcome SMS, ₹450 payment
  allocation, confirmation SMS DELIVERED, PDF receipt, reports, WorkManager job registered.

## Next task
Install the debug APK on a physical Android 10+ phone and verify: real SMS send/delivery per SIM, a scheduled reminder
at its due time, biometric prompts, and restore from a backup file.
