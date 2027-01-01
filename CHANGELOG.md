# Changelog

All notable changes to VoidCat are recorded here.

## `v1.1.6` (2027-01-01)

### Added
- **Isolated Eitaa Mini-App support (zero impact on main VoidCat)**:
  - Added `src/services/eitaaBridge.ts` activated strictly via `VITE_PLATFORM=eitaa` (`npm run build:eitaa` → `dist-eitaa/`) or `/?eitaa=1`, leaving main Web/Android/iOS/Desktop builds 100% unchanged with zero external script requests.
  - Injects Eitaa's official `https://developer.eitaa.com/eitaa-web-app.js` directly from Eitaa's domain first in `<head>` on Eitaa builds (never bundled locally).
  - Wires `ready()`, `expand()`, `disableVerticalSwipes()`, Void/Clay theme colors, and native `BackButton` (hidden on home screen, closes top modal/overlay on sub-views).
  - Added `worker/eitaa.ts` and `POST /api/eitaa/auth` with exact HMAC-SHA256 `initData` verification (constant-time compare, 24h `auth_date` check), plus atomic one-time welcome message delivery (`https://eitaayar.ir/api/app/sendMessage`) tracked in `DemoQuotaDurableObject` (`eitaa_welcomed` table, requires Cloudflare Secret `EITAA_BOT_TOKEN`).
  - Defaults language to `fa` in Eitaa mode, hides external download/GitHub/Coffee/crypto links, and displays Iranian emergency/referral numbers (`115`, `123`, `1480`, `110`) and AI limits inside Privacy.
- **Eitaa Web `<iframe>` compatibility**: updated `public/_headers` to use `Content-Security-Policy: frame-ancestors 'self' https://web.eitaa.com https://*.eitaa.com https://*.eitaa.ir;` instead of `X-Frame-Options: SAMEORIGIN` (keeping `X-Frame-Options: DENY` on `/api/*`).

### Fixed
- **Accurate global vs device Demo quota error scope**: `getLocalizedErrorMessage` in `useVoidCatStore.ts` now checks `getLastDemoQuotaScope() === 'global'` and shows `errors.demoQuotaGlobal` when the shared daily pool is exhausted instead of misleading device-limit text.
- **Prevented phantom Demo quota retries**: capped Demo mode at `MAX_JSON_REPAIRS = 1`, `MAX_NETWORK_RETRIES = 0`, and `MAX_RATE_LIMIT_RETRIES = 0` in `aiAdapter.ts` (BYOK unchanged).

## `v1.1.5` (2027-01-01)

### Fixed
- **Live `db.reminders` visibility in Void AI prompts**: passed `state.reminders` into `buildMasterSystemPrompt` so `due_today_reminders` and `upcoming_reminders_48h` reflect real reminders scheduled in `Settings > Reminders`, `CatPopup`, Brain Dump, or Void Chat (not only legacy inline `[REMIND:...]` lines).
- **Immediate offline-first fired reminder display on reopen**: `fireDueReminders()` now promotes a newly-fired reminder straight to the active card on screen (demoting an idle previous card safely to `hidden_queue`, while leaving any actively ticking focus timer uninterrupted) with zero network or AI dependency.
- **Stricter anti-hallucination card guard**: `filterUnsolicitedChatMutations` now blocks unsolicited `add_to_queue`, `add_and_activate`, `replace_active`, and `schedule_task` mutations even when a model emits an unknown/null/complaint intent (not only `playful_or_chat`).
- **Safe rolling AI memory cap & rollover pruning**: capped AI-authored lines in `applyCoreMemoryUpdateText` (`50` lines / `4,000` chars) while keeping user-authored `manualMemoryLines` 100% immune and never dropped; ran `pruneExpiredMemoryReminders` inside `checkDueScheduledTasks` across midnight rollovers too.
- **`CatPopup` suggestion chip guards**: prevented empty-label buttons and guarded suggestion chip clicks against `isAiBusy` / rapid double-taps.

### Improved
- **~65–75% fewer prompt tokens in utility modes**: switched `grinder`, `quick_swipe_eval`, `timer_stop_eval`, `rest_overtime_eval`, `weekly_compaction`, and `re_entry_recalibration` to focused lean system prompts (~700–1,000 tokens instead of ~3,100–3,400) and deduplicated `user_manual_protected_lines` when already present verbatim inside `living_core_memory`.
- **Inline Reminder Edit (`Settings > Reminders`)**: added a clean pencil Edit button (`updateReminder`) next to Delete to update reminder text and time in place with automatic OS alarm rescheduling.

## `v1.1.4` (2027-01-01)

### Fixed
- **Urgent reminder `CRITICAL` protection (`fireDueReminders`)**: reminders carrying real-world urgent stakes (medicine, bills, rent, exams, doctor, deadlines) now automatically inherit `CRITICAL` priority when firing into task cards via `hasExplicitUrgencyOrCriticalCue()`, preventing accidental drops into the Black Hole. Normal reminders stay `NORMAL`.
- **Accurate Privacy & Docs parity**: updated `PRIVACY.md`, `PRIVACY.fa.md`, `README.md`, and `README.fa.md` to accurately explain the automatic built-in Free Daily Demo (`8/day`, SQLite Durable Object `DEMO_QUOTA_DO`, signed `HttpOnly` cookie `vc_did`), why Reminders exist as an antidote to ADHD Time Blindness, honest `tinyasr` expectations, `worker/` vs `server.ts` separation, exact main JS bundle size (`~588 kB` / `~160 kB` gzip), and the local-first/AI egress boundary.

### Improved
- **Quiet upcoming reminder whisper (`ZenTunnelView`)**: when a scheduled reminder is within the next 2 hours, displays a single neutral muted line (`HH:MM · title`) beneath the timer (zero red badges, zero pulsing, respects 12h/24h & RTL isolation) to eliminate Time Blindness inside Single-Card Blinder mode.
- **Gentle Shredder depth nudge (`ZenTunnelView`, all 13 locales)**: when shredded 3+ layers deep, displays a calm muted line (`tunnel.shredDepthNudge`) inviting the user to start the tiny step instead of endlessly shredding — without ever disabling recursive shredding.

## `v1.1.3` (2027-01-01)

### Fixed
- **Cloudflare Demo quota refill/bypass bug (`kvBound: false` in production)**:
  - Live `/api/demo/status` reported `"kvBound": false`, causing the Worker to fall back to isolate-local `memoryBuckets` and silently refill users back to `8/8` on every new Worker isolate, PoP switch, or deploy (allowing far more than 8 requests/day).
  - Added a globally strongly-consistent **SQLite-backed Durable Object** (`DemoQuotaDurableObject`, bound as `DEMO_QUOTA_DO` in `wrangler.jsonc` with Free-plan `new_sqlite_classes` migration) that atomically reserves/releases quota across all edge regions and domains (`voidcat.mbnd.ir` & `voidcat.mbnd-coder.workers.dev`) with zero manual KV setup required and automatic pruning of previous UTC days.
  - Fixed the KV fallback eviction sort order to retain the highest-count entries first (instead of dropping arbitrary entries back to `0` quota), kept all VoidCat AI features fully enabled in Demo mode, and refunded empty/5xx/404/410 upstream replies atomically (`502 DEMO_EMPTY_RESPONSE`).
  - Added `storageBackend` (`durable_object` | `kv` | `memory`) to `/api/demo/status` and dispatch metadata.
- **Seamless automatic recovery instead of manual Reload screen**: added `Cache-Control: no-cache, no-store, must-revalidate` for `/` and `/index.html` in `public/_headers`, plus bounded auto-reload recovery (`vc_auto_reload_ts`, `vc_auto_reload_count`, up to 2 attempts per 60s) on `vite:preloadError`, chunk-load `unhandledrejection` (`src/main.tsx`), and `AppErrorBoundary` (`src/App.tsx`).

## `v1.1.2` (2027-01-01)

### Fixed
- **Per-task AI reminder routing in `boot_up`, `boot_up_audit`, and `cat_dispatch`**:
  - Added `scheduled_reminders` and per-item `defer_until_iso` directly to the `boot_up` and `boot_up_audit` schemas and store handlers, so mixed brain dumps (e.g., `"work on laptop now and have tea at 1:32"`) keep the immediate task on screen and put the future-timed item strictly into **Reminders** with zero premature card.
  - Added `extractScheduleFromTaskTitle()` to detect embedded clock/offset labels inside any individual card title (e.g., `"چای بخورم (۱:۳۲)"`), strip the parenthetical time cleanly, and route only that task to `db.reminders` (fixing multi-task messages where whole-message promotion could move unrelated immediate tasks).
- **Wrong-language hallucinated task guard**: added `isWrongScriptHallucinatedTask()` across `boot_up`, `boot_up_audit`, `task_mutations`, and `mid_day_queue` so a pure-Latin translated duplicate can never leak into a pure Persian/Arabic brain dump or pop onto the screen unexpectedly (mixed Persian+English technical terms stay allowed).
- **Persian/Arabic RTL clock direction**: wrapped the `Hour : Minute` picker row (`24h` and `12h`) inside `ReminderDateTimePicker` with `dir="ltr"` and isolated formatted RTL time digits in `calendar.ts` with Unicode LTR isolates (`\u2066...\u2069`) so times always read `01:32` (never reversed `32:01`).

## `v1.1.1` (2026-12-31)

### Fixed
- **Demo quota strictly isolated from personal API keys (BYOK)**: added `clearDemoQuotaState()`, excluded `local_llm` from auto-demo, scoped `demo_quota_exceeded` strictly to active Demo requests, cleared stale reset timestamps when saving personal credentials, and prevented `SettingsModal` from calling `fetchDemoStatus()` when using a personal API key.
- **AI & offline reminder creation, firing, and auto-deletion**:
  - Upgraded `resolveDeferralTimestampMs` to normalize Persian/Arabic digits, auto-convert accidental Jalali years (`1350..1500`), parse time-only `HH:mm` values, and accept `deferMinutes >= 1`.
  - Auto-promoted `add_and_activate` / `add_to_queue` / `replace_active` mutations carrying future timestamps (from AI fields, `deferral`, or `extractExplicitClockScheduleFromMessage`) directly into `schedule_task` so prompts like `"at 23:40 eat dinner"` go strictly into Reminders with zero premature active card.
  - Fixed `armTaskRemindersFromStorage()` so it always emits `emitReminderFired()` on Android, Desktop, and Web (instead of silently skipping native platforms), wired Capacitor `localNotificationReceived`/`localNotificationActionPerformed` listeners, tightened due-reminder heartbeat in `App.tsx` to `10s`, and triggered deduped toast/notification dispatch from `fireDueReminders`.
- **True background keep-alive when app is completely closed**:
  - **Android:** added `android:stopWithTask="false"` and `SharedPreferences` + `onTaskRemoved()` AlarmManager restart on `VoidCatTimerService`; added native `VoidCatReminderReceiver` (exact `AlarmManager` with `setAndAllowWhileIdle` fallback, `voidcat_reminders_v3`, `voidcat_gentle.wav`, `vc_notif_large`) + `VoidCatReminderBootReceiver` (`BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`, `TIME_SET`, `TIMEZONE_CHANGED`) + `VoidCatReminders` bridge with Android 13+ permission request.
  - **Desktop (Tauri):** enabled `tray-icon` with `Open VoidCat` / `Quit VoidCat`; closing the window hides to the system tray when available so the Rust wall-clock notification scheduler stays alive in the background.

### Improved
- **Timer & Focus tab redesign**: replaced the cluttered stepper grid and 24-button day-cutoff wall with a calm segmented control (`Stopwatch` / `Pomodoro`), aligned dropdown rows, a single sleek `Day Reset Time` selector, a grouped matte toggles card, and a cleanly separated Voice Input section.
- **Reminders tab & picker redesign**: removed all default quick-preset chips (`+30m`, `+1h`, `20:00`, `Tomorrow`), added custom-wrapped vertically centered dropdowns for Day/Month/Year/Hour/Minute, sleek Calendar & Clock selectors on one clean row, and explicit validation feedback for past timestamps.
- **Spacious `CatPopup` & messenger-style input**: expanded chat sheet height to `min(86dvh, 820px)` for comfortable reading of long replies, while starting the message textarea compact at a single line (`44px`) that auto-grows cleanly as you type up to `160px`.

## `v1.1.0` (2026-12-31)

### Added
- **Dedicated Reminders tab & strict fire-to-card workflow**: moved scheduled reminders into their own `Settings > Reminders` tab (`db.reminders`, Dexie v2) and migrated legacy `[REMIND:...]` lines out of Memory. Future reminders never appear prematurely as active cards; when their time arrives, only the fired reminder is auto-deleted and a real persistent task card is created until you mark it Done, Shred, or Black Hole.
- **Reusable multi-calendar & clock-format Date/Time Picker** (`ReminderDateTimePicker`): pure-JS bidirectional conversion for **Gregorian** (default), **Jalali (Shamsi)**, and **Hijri (Islamic)** calendars plus **24-hour** (default) and **12-hour AM/PM** clocks, with quick presets (`+30m`, `+1h`, `Tonight`, `Tomorrow`). Internal timestamps remain canonical UTC epoch ms so AI and OS schedulers never conflict.
- **Offline Reminder Tool in `CatPopup`**: added a 5th offline tool (`cat-tool-reminder`) right alongside Shred, Add Task, Defer, and Urge Surfing.
- **Automatic Daily-Quota Demo & hardened dual-bucket quota**: apps with no personal API key automatically use the built-in Demo backend (no extra button on Screen Zero). The Demo quota card now sits cleanly below API key / model / Ping fields and displays remaining/limit plus local reset time. Cloudflare Worker (`worker/index.ts`, `worker/quota.ts`) upgraded to signed `HttpOnly` cookie + hashed IP dual-bucket quotas.
- **Gentle custom Android chime & auto-updating PWA**: synthesized `res/raw/voidcat_gentle.wav` on notification channel `voidcat_reminders_v3` and switched PWA service worker to `registerType: 'autoUpdate'` (with `onNeedReload` suppressed so active sessions never reload mid-task).

### Fixed
- **Demo to Offline to Online trap**: switching back to Online now runs instantaneously via `switchToOnlineMode()` without blocking on `pingAIProvider` (and `pingAIProvider` now reports `network_timeout` instead of a misleading `API key required` error when the Demo endpoint is unreachable).
- **Phantom in-memory future task cards**: stopped `sendCatMessage` and `confirmPendingMutations` from injecting newly scheduled future reminders into in-memory `tasks` state before trigger time.
- **Atomic reminder firing**: wrapped `fireDueReminders` in a Dexie read-write transaction so concurrent timers, events, or tabs never duplicate task cards.
- **Sorted adaptive day cutoff**: `computeAdaptiveDayCutoffHour` now sorts closed sessions chronologically by `endedAt` before selecting the latest 7.
- **Cleaner UI**: compact translucent `CatPopup` (`bg-black/25`, capped height), roomier auto-growing textareas in `CatPopup` and `ShutdownAndAutopsy`, and smoother tutorial fade transitions.

## `v1.0.13` (2026-12-31)

### Fixed & Improved
- **Real Tauri desktop notification backend & Rust wall-clock scheduler**: added native `notify-rust` commands (`check_desktop_notification_status`, `show_desktop_notification`, `schedule_desktop_notification`, `cancel_desktop_notification`) so Linux/macOS/Windows report real OS/D-Bus errors instead of swallowing them and scheduled alerts fire cleanly on time even when the WebView is throttled.
- **Persistent Web/Desktop timed reminders & 10s reconciliation**: persisted break/Pomodoro end notifications (`voidcat_timed_notifs_v1`), resumed task/memory/deferred reminders on every hydrate, armed active timers when turning nudges ON mid-session, and kept the notification status + Allow + Test panel always visible in Settings.
- **Web notification permission prompt fix**: preserved synchronous transient user activation in `handleSendTestNotification` (no `await` before `Notification.requestPermission()`), switched to standard Promise-first permission request, checked `window.isSecureContext`, and removed the premature 3.5s dialog timeout on normal browser tabs.
- **First-time Demo example gating**: restricted the `Try an example` button strictly to first-time Demo mode before the first brain dump.
- **Calm overrun notice & performance cleanup**: replaced the noisy `+10m` overrun row and duplicate `Stop & check` button with a single quiet whisper line + dismiss button, stopped idle 500ms timer polling in `ZenTunnelView` / `UrgeSurfingView`, and deferred non-primary cat avatar preloading until idle.

## `v1.0.12` (2026-12-31)

### Fixed
- **macOS DMG CI race (`macos-arm64` / `macos-x64`)**: switched macOS release jobs from `bundle_dmg.sh` to `--bundles app` + deterministic `hdiutil create` with stale volume detach and 3 retries (fixes `hdiutil: couldn't eject "disk2" - Resource busy`).
- **Web & Desktop notifications**: added `getEffectiveNotificationPermission()` across Capacitor/Tauri/Web, handled Tauri v2 `is_permission_granted` `null` (prompt) state cleanly, delivered desktop web notifications directly via `Notification` API before SW fallback (keeping SW-first on mobile web), and gave test notifications unique tags so repeated clicks trigger fresh OS alerts.
- **In-app notification toast visible above Settings**: moved `hud-inapp-notice` to a dedicated `z-[80]` layer above `SettingsModal` (`z-50`) so clicking **Send test notification** gives immediate visible feedback without closing Settings.
- **InteractiveTutorial reopen cutout fix**: reset `stepIdx`, `prevViewKeyRef`, `rect`, and `boxVisible` on close/reopen and wait for an exiting Settings modal to unmount before measuring, eliminating stale highlight boxes on the wrong tab/screen.

## `v1.0.11` (2026-12-31)

### Improved & Fixed
- **Smooth spotlight tutorial fade-in**: measures targets silently before fading the ring in (eliminates the highlight box jumping/flying from the top-left corner on mount and station changes), gliding smoothly only within the same view.
- **Calmer, eye-friendly motion curves**: softened station transitions (`0.24s`), theme fades (`0.30s`), button/card/tab/menu curves (`240–360ms cubic-bezier(0.22, 1, 0.36, 1)`).
- **Live elapsed timer during AI waits** (`FixedHud`, `CatPopup`): displays ticking seconds (`12s` / `1:14`) while connecting so long free-tier Demo waits feel clearly alive.
- **Extended Demo AI timeouts (`120s` worker / `130s` client)** and honest 1–2 minute wait note across all 13 locales and READMEs.

## `v1.0.10` (2026-12-31)

### Added
- **Multi-provider Cloudflare Daily-Quota Demo Worker** (`worker/index.ts`, `worker/quota.ts`, `wrangler.jsonc`): supports built-in Cloudflare Workers AI (`env.AI`, 10,000 free Neurons/day, default `@cf/google/gemma-4-26b-a4b-it`), any OpenAI-compatible URL (Groq, OpenRouter, DeepSeek, Cerebras, etc.), Gemini, and Anthropic with hashed-IP daily quotas (`DEMO_QUOTA_KV`, optimized to 1 KV write per request), fair quota refunds on upstream errors, CORS allowlisting for Web/Capacitor/Tauri, and automatic failover between `voidcat.mbnd-coder.workers.dev` and `voidcat.mbnd.ir`.
- **Demo quota reset timestamp**: shows exact local reset time when the daily demo limit is reached.
- **Safe Debug Report button** (`Settings > Memory & Data`): copies a redacted diagnostic snapshot (zero API keys, zero task titles, zero memory lines).
- **Calm monthly backup reminder** on `BootDumpView` when a user has 15+ stars and no backup in the last 30 days.
- **First-visit sample brain dump chip** on `BootDumpView` (shown only when input and queue are empty).
- **SEO & social share assets**: `public/og-image.jpg`, `public/og-image-fa.jpg`, `public/robots.txt`, `public/sitemap.xml`, canonical URL, Open Graph/Twitter cards, and `SoftwareApplication` JSON-LD.
- **GitHub Issue Templates** for bug reports and AI model compatibility tracking.
- **Smooth spotlight tutorial fade-in & calmer motion curves** (`InteractiveTutorial.tsx`, `src/index.css`): prevents the highlight ring from flying down from the top-left corner on mount/station switches and softens UI transition curves.
- **Extended Demo AI timeout (`120s` worker / `130s` client)** and honest 1–2 minute wait note across all 13 locales and READMEs.
- **Safari 7-day eviction notice** inside `Settings > Memory & Data` for non-standalone Safari browsers.
- `npm test` script in `package.json`.

### Fixed
- Error classification for `404` / unsupported models (including `gemini-3.8-flash`) now maps cleanly to `errors.modelNotFound` instead of `server_error` or `settings.modelRequired`.
- Longer slow-network / thinking-model timeouts (`35s` ping, `75s` inference, `110s` wall, `maxOutputTokens: 16384`).
- Eliminated double/triple flashing AI errors behind `SettingsModal` and raised global auto-clear timeout from `4.5s` to `10s`.
- Settings Offline/Online toggle no longer locks during ping, cancels in-flight checks, and closes Settings automatically into the target screen.
- `useDemoMode` is no longer bypassed when a default provider `baseUrl` remained in settings.
- `tinyasr` offline voice pack no longer wipes `localSttDownloaded` on transient CacheStorage/IDB read errors, and re-checks cache before redirecting.
- `CatPopup` no longer auto-closes after passive `app_actions` when no card mutation ran.
- `next_task` blocks unsolicited task creation when chat only contains a short greeting.
- Improved run-on ADHD brain-dump splitting for unpunctuated Persian and English prose.
- Removed leftover hardcoded word (`مسواک`) from `EXPLICIT_TASK_OR_SUGGESTION_PATTERN` and removed leftover personal joke text from `masterPrompt.ts` and docs.
- Upgraded `59` micro-text lines (`10px`/`11px`) across production components to readable `text-xs` (`12px`).
- Gated `QaTimeTravelDrawer` behind `import.meta.env.DEV` so no QA bundle ships in production.
- Trimmed duplicate prose across `masterPrompt.ts` to reduce token overhead and improve small-model instruction focus.
- Removed unused `metadata.json`, `autoprefixer`, and `72` dead `g_sz_*` guide locale entries; moved build-only packages to `devDependencies`.
- Replaced static README test-count badge with live GitHub Actions CI badge, added `voidcat.mbnd-coder.workers.dev` beside `voidcat.mbnd.ir`, and clarified model-quality limits.

## `v1.0.9`
- VPN Fake-IP compatibility, PBKDF2-v2 passcode hashing, offline autopsy log pruning, LIFO modal focus trap, cross-tab AI lock hardening, compact `boot_up_audit` prompt, starter-block duplicate rejection, and 15/15 cross-platform release artifacts.
