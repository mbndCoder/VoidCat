# Changelog

All notable changes to VoidCat are recorded here.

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
