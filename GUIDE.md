# VoidCat: Complete Usage Guide

English | [🇮🇷 راهنمای فارسی](GUIDE.fa.md) | [← Back to README](README.md)

This guide covers every screen, control, gesture, timer mode, AI connection option, offline tool, voice pack, memory rule, and backup setting inside VoidCat.

---

## 1. First Launch (Screen Zero)

When VoidCat opens for the first time, you see a short intro, language selector (13 languages with automatic RTL/LTR layout), theme toggle (`Void` dark / `Clay` light / `Auto`), Privacy link, and two entry paths:

- **Start with AI:** Core VoidCat experience. Connect your own API key in Settings so Void can organize your thoughts, break down hard tasks, schedule future items, evaluate focus blocks honestly, and run nightly reflections.
- **Offline (Manual Mode):** Straight to a manual single-card queue without waiting for network checks or failing requests. You can reconnect AI later anytime from Settings or the offline bar.

Inside the app, you can replay the live **Spotlight Walkthrough** anytime in **all 13 UI languages** (separate guided tours exist for AI mode and Offline mode, highlighting one real UI control per step — including Text Size, 2-step Passcode + Biometric Lock, Standby Hours & Minutes, Stealth fullscreen, Live Android background timer, native/offline voice, and auto day rollover).

---

## 2. Setting Up Your AI Connection (BYOK)

Open **Settings (gear icon, top-left) > AI**.

VoidCat ships with zero built-in API keys and zero locked models. You choose one of three adapter types:

| Adapter | Typical Use | Notes |
|---|---|---|
| **OpenAI-Compatible** | OpenRouter, Groq, DeepSeek, Ollama, LM Studio, custom proxies | Enter your `Base URL` (e.g., `http://localhost:11434/v1` for local Ollama), `Model ID`, and `API Key` (optional for local). |
| **Google Gemini** | Google AI Studio keys (`gemini-flash-lite-latest`, etc.) | Default model field can be typed freely or picked from optional suggestions. |
| **Anthropic (Claude)** | Direct Anthropic API or compatible proxy | Enter your Anthropic endpoint, model ID, and API key. |

Tap **Test Connection** to verify reachability. VoidCat shows elapsed seconds, allows cancelling immediately, and catches missing model IDs instead of spinning indefinitely.

<a id="free-api-key"></a>

### Where to Get a Free AI API Key

You do not need a paid subscription to try VoidCat with online AI. Several official developer platforms offer legitimate free tiers (with rate limits that may change over time):

#### Quick Setup: Google Gemini (Google AI Studio)
1. **Network check (Iran users):** Google AI Studio and Gemini API are geo-restricted in Iran. Connect a reliable VPN first and use the global build of your browser rather than restricted local store copies.
2. Open [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and sign in with a Google account.
3. Click **Create API key**, choose a project (or create one), and copy the generated key (`AIza...`). Keep this key private; never paste it into public screenshots or Git repos.
4. In VoidCat, open **Settings > AI**, select **Google Gemini**, paste your key into **API Key**, enter a model such as `gemini-flash-lite-latest` (or another available free-tier model), and tap **Test Connection**.

#### Curated Directories of Other Free Official APIs
For actively maintained, live-verified lists of permanent free tiers across **OpenRouter (free models), Groq, NVIDIA NIM, Mistral AI, GitHub Models, Cloudflare Workers AI, Cerebras, Cohere**, and more:

- **[mnfst/awesome-free-llm-apis](https://github.com/mnfst/awesome-free-llm-apis)** (~15.8k GitHub stars, actively updated): permanent free tiers for text inference with OpenAI-compatible endpoints and direct links to each provider's API key page.
- **[open-free-llm-api/awesome-freellm-apis](https://github.com/open-free-llm-api/awesome-freellm-apis)** (~7k GitHub stars, synced daily): `296+` free LLM APIs across `21` providers with rate-limit tables and credit-card requirements.

*(Both links were verified live HTTP 200 on 2026-12-25.)*

> Want zero network dependency and zero API keys? Install **Ollama** or **LM Studio** locally and connect VoidCat via **OpenAI-Compatible** (`http://localhost:11434/v1`), or use **Offline (Manual Mode)**.

---

<a id="desktop-demo"></a>

## Live Desktop Demo (Online AI Session)

The recording below walks through VoidCat running live on desktop with a real AI key: Brain Dump, Battery calibration, Critical Shield bounce, quick-swipe honesty check, task Shredder, Black Hole drop, Queue Clear, and asking Void for a new card (`brush teeth`) with automatic popup close.

<div align="center">
  <img src="docs/assets/voidcat_demo_en.gif" alt="VoidCat live desktop demo with online AI" width="100%" />
  <br />
  <sub>Real-time capture · 1280×720 scaled to 960×540 · Zero API key exposed</sub>
</div>

---

## 3. Starting Your Day: Brain Dump & Battery Bar

1. **Brain Dump:** Type or speak whatever is on your mind: tasks, deadlines, errands, worries, or things you already finished today. Commas or separate lines work fine.
   - If you type something vague (like "I want to be more disciplined"), Void asks one grounding question to narrow it down to a concrete area instead of inventing fake tasks.
   - If you state a name, goal, constraint, or recurring schedule, Void saves it into your Living Memory.
2. **Battery Bar:** Set your current real physical and mental energy level (default `50%`). Void uses this together with your task list to order and size your first active card.
3. **Return Gate (if a previous session stayed open):** Void lets you close the unfinished session cleanly or continue an incomplete task deliberately, without punishing red "Overdue" badges.

> **Honest note — VoidCat is not a mind reader:** Void works like a mirror, not a magician. If you leave out what actually matters, fake your energy percentage, sugarcoat how long things really take, or hide real constraints (pain, exhaustion, bad sleep, deadlines, recurring distractions), Void only gets a blurry picture and cannot reflect anything useful back. You do not need to write long essays — just keep it plain and honest.

#### Optional: Bringing Context from Another AI (Short Export Prompt)
If you already use ChatGPT, Claude, or Gemini heavily and do not want to retype your core background on day one, you can paste this short prompt into that AI, **review the result carefully and delete anything private, sensitive, or inaccurate**, and paste the short factual bullets into **Settings > Memory** (or your first Brain Dump):

```text
Summarize only durable, factual context about me in 6-10 short bullet points for a focus/task app called VoidCat.
Include only: preferred name, main active goals/projects, recurring blockers or avoidance patterns, real physical/schedule/accessibility constraints, and how I prefer responses (language, tone, sentence length).
Strict rules: plain facts only. Zero flattery, zero pep talks, zero guesses, zero diagnoses, zero secrets/passwords/financial details.
```

*(Never dump raw long chat histories into VoidCat — keep it short, literal, and honest.)*

---

## 4. The Zen Tunnel (One Active Card)

Only **one task card** sits on screen at a time. The rest stay hidden in your queue so your working memory stays clear.

### Top Bar (Always Available)
- **Settings (top-left):** AI setup, timers, sound, notifications, voice pack, memory, theme, language, privacy, GitHub source, and optional coffee link.
- **Shutdown / Sleep (top-right):** Choose between a **Temporary Nap** (pauses your queue without wiping today) or **Full End of Day** (nightly reflection + clean slate for tomorrow).

### Active Card Actions
- **Done:** Marks the current task finished and advances to the next step.
  - *Quick-Swipe Check (5-Minute Grace Window):* Finishing a `10m` task in `5m` (or a `<=5m` task in `>=15s`) never triggers a warning. Only genuinely unrealistic instant ticks (seconds after appearing or almost zero timer time) ask calmly whether it was really done.
  - *Earned Rest:* Void only offers a recovery break after real sustained effort (e.g., `25+` minutes verified focus, a heavy `40+` minute root task, or stacked legitimate completions). Tiny errands like brushing teeth or drinking water advance cleanly with zero fake cheerleading and zero unsolicited break offers.
- **Shred (Break It Down):** Visually slices the active card itself into 3 real pieces and splits an intimidating task into 3 tiny sequential physical micro-steps (recursively if needed). Parent task status stays protected until its pieces finish.
- **Black Hole (Drop / Void):** Drops a `NORMAL` task cleanly with an immediate **Undo** toast.
- **Critical Shield (`CRITICAL` tasks):** Tasks tied to real urgency, exams, bills, taxes, insurance, loans, flights, interviews, contracts, thesis defense, outages, or medical stakes bounce back out of the Black Hole (per-clause check, so negating one task never drops urgency on another). To drop or defer a Critical item, provide a brief concrete reason (or negotiate inside Void's popup).
- **Inline Edit (pencil icon):** Adjust title, estimated minutes, or priority right on the card.

### Focus Timer Modes (Settings > Timer)
- **Ascending Honest Stopwatch:** Counts upward from `00:00` using pause-aware timestamp math (`Date.now() - startedAt` minus paused intervals) so mobile sleep or tab switches never reset your elapsed time. When you stop, pick `Pure Work`, `Mixed`, or `Distraction` and add a short honest note if helpful.
- **Zombie Timer Guard (`>180m`):** If a timer stays running past 3 hours (for example, forgotten overnight), Void asks for your real worked minutes instead of crediting fake focus.
- **Post-Leisure Recalibration (`35m+`):** Returning after an extended break triggers a calm energy recalibration check and a tiny 2-minute bridge step back in.
- **Custom Pomodoro:** Configure your own focus length, short break, long break length, and how many blocks trigger a long break. All numeric inputs normalize Persian (`۰-۹`), Arabic (`٠-٩`), and Latin (`0-9`) digits seamlessly.
- **Stealth Focus Mode:** Hides extra card controls and dims corner buttons. On native Android (and browsers supporting Fullscreen), it also enters true immersive fullscreen by hiding status and navigation bars while keeping swipe gestures smooth.
- **Soft Overrun Nudge (No Popups):** When a running task crosses `max(2x estimate, estimate + 10m)` (`5→15m`, `10→20m`, `20→40m`, `60→120m`), Void shows only a quiet inline amber line under the timer (`Continue +10m` / `Stop & check`) plus one silent background OS ping if reminders are enabled.
- **Live Background Timer (Android):** While a focus block, Pomodoro, or break timer runs on Android, a silent ongoing honey-amber (`#E59A46`) native chronometer notification (`VoidCatTimerService`) displays the live `MM:SS` countdown/elapsed clock even when WebView is backgrounded.
- **Adaptive Logical Day Rollover (`dayCutoffHour`):** Smart mode learns your true closing hour across **all 24 hours** (circular mean mod 24, fallback `04:00` if variance is high or `< 3` closes exist) — handling early sleepers, night owls, and shift workers alike. You can also pick **any of the 24 hours (`00:00–23:00`)** inside the custom matte picker in **Settings > Timer**. Both manual End Day and auto rollover plot stars strictly for verified non-suspect work.
- **Native File Manager Backup (Android):** Tapping **Export JSON** opens Android's native **Files / Save As** picker (`ACTION_CREATE_DOCUMENT`) so you can save directly to Downloads or any folder (no noisy Share sheet).
- **Voice Input Compatibility (All Platforms):**
  In-app voice uses **offline-only `tinyasr` v10 (WASM)** with `CacheStorage` + `IndexedDB` fallback across **Web (Chrome, Edge, Firefox, Safari), Linux (WebKitGTK audio-only permission hook), Windows (WebView2), macOS (WKWebView mic entitlements), Android, and iOS**. Tapping the mic before downloading jumps straight to Settings > Timer > Offline Voice Pack. For online dictation, use your phone or OS keyboard directly.
- **Break Overtime Grace:** Rest timers include a quiet `2`-minute grace window before counting upward in muted red overtime.

---

## 5. Talking to Void (Cat Popup)

Tap the VoidCat button at the bottom of the Zen Tunnel (or on Queue Clear) to open Void's popup.

What you can do in plain language (any of the 13 languages, dialects, or transliterations like Finglish):

- **Add or replace tasks immediately:** "Add brush teeth", "Delete this and put eat an apple instead" (atomic swap; destructive ops run before constructive ops).
- **Defer or schedule future tasks:** "Push this to Thursday 5pm", "Remind me in 3 days at 17:00" (calculated from your live device clock across Gregorian, Shamsi, and Qamari calendars where relevant).
- **Ask for the next step:** When the queue empties, Void reads your recent chat turns rather than stale morning Brain Dump notes, and asks honestly if nothing concrete remains.
- **Push back or clarify:** If Void misreads you, say so. Void updates course instead of repeating slogans.
- **Request a Nap or End Day:** Ask for a nap or sleep card and Void attaches the real `Temporary Nap` or `End Day` button chip.
- **Full consent-bound app control (`app_actions`):** Ask Void directly to set energy %, switch theme (`auto`/`void`/`clay`), language, font scale, timer mode, `dayCutoffHour`, sound, stealth, offline mode, standby reminders, control the timer, or open any panel/view. Ask to mark or unmark the active task `CRITICAL` and Void updates it immediately.
- **Safety confirmations:** If you only report pain, illness, or a blocker without asking to delete or reschedule, your card stays untouched (or shows a one-tap confirmation card with the proposed date).

Whenever a direct mutation succeeds (adding, replacing, editing, or deleting a card), Void's popup **closes automatically** so your focus lands straight back on the active card.

---

## 6. Urge Surfing (10-Minute Wave Pause)

When you face a strong impulse or distraction craving, open Void's popup and start an **Urge Pause**. It runs a calm timer (default `10` minutes, customizable) with a practical replacement action so you ride out the urge spike without shaming yourself.

---

## 7. Offline Mode (Manual Queue)

If your connection drops or you deliberately choose Offline Mode:

- Your in-progress tasks are **never wiped**.
- Inside Void's popup, manual tools replace AI chat:
  - **Manual Shred** (split into 3 sub-steps yourself)
  - **Add Card** (direct capture to queue or active slot)
  - **Critical Defer / Removal** (manual reason form, zero lockouts)
  - **Urge Pause** (local wave timer)
- When AI reconnects later, **Ghost Sync** quietly hands Void a summary of completed, dropped, or timed offline events so it stays in sync without nagging.

---

## 8. Offline Voice Input (`tinyasr`)

- **One clean offline engine across every platform:** VoidCat intentionally avoids flaky browser/cloud speech APIs. In-app voice runs strictly through the optional `dkaraush/tinyasr` v10 WASM pack (`~30–38 MiB` per language, covering all 13 UI languages).
- **One-tap setup:** Tap any microphone button before downloading and VoidCat takes you straight to **Settings > Timer > Offline Voice Pack**. Once downloaded, transcription stays local on-device via `CacheStorage` (with `IndexedDB` fallback for `tauri://`, `capacitor://`, and restricted WebViews) and uploads zero audio.
- **Online dictation:** If you prefer cloud speech-to-text, use your phone or OS keyboard's built-in dictation button anytime.
- Sending a voice message automatically stops the mic and clears the draft text.

---

## 9. Living Memory & Separate Reminders

Open **Settings > Memory & Data** for durable facts and **Settings > Reminders** for scheduled alerts:

- View and edit everything Void knows about you (`living_core_memory`).
- **Manual lines you add or edit are locked** (`user_manual_protected_lines`): Void adapts to them on every turn (for example, preferred name, chronic pain, autism/short-sentence preference, or communication style) and cannot overwrite or delete them.
- **Joke guard:** Absurd humor or roleplay is ignored and never stored.
- **Separate Reminders (`Settings > Reminders` & Offline `CatPopup`):** Future reminders live in their own table (`db.reminders`) with your choice of **Gregorian**, **Jalali (Shamsi)**, or **Hijri (Islamic)** calendar and **24h** or **12h AM/PM** clock. No premature task card appears right away; when the trigger time arrives, only that fired reminder is auto-deleted and a real persistent task card appears until you complete or delete it.
- **Wipe memory:** Clear AI memory anytime with one confirmation; Void immediately stops referencing deleted names or facts.

---

## 10. Notifications & Sound

- **In-app sound:** Off by default. Turn it on in **Settings > Timer** if you want quiet audio cues.
- **Break-end, Standby & Background Delivery Matrix:** Configure standby reminders down to both hours (`0–72`) and minutes (`0–59`). All notification copy is localized across all 13 UI languages.
  - **Android:** Uses channel `voidcat_reminders_v3` with the bundled gentle chime (`voidcat_gentle.wav`), fires even when closed (`allowWhileIdle`), and shows the full-color VoidCat icon when expanded (`largeIcon`); Android OS keeps the top status-bar silhouette (`smallIcon`) monochrome white.
  - **Desktop (Tauri):** Uses a native Rust wall-clock scheduler (`notify-rust`) while the app process is running (even minimized or throttled).
  - **Web / PWA:** Fires reliably while a tab is open or backgrounded. Standard browsers cannot fire local scheduled alerts after the browser tab/process is completely closed (without a Web Push server), so VoidCat catches up any missed reminder immediately as a persistent task card when you reopen.
- **My Sky:** Every completed day adds a calm star to your scrolling star sky (no numeric scores, no streaks, no red gaps). Supports `1,200+` stars smoothly with viewport culling.

---

## 11. Appearance, Backup, Restore & Privacy Lock

- **Text Size (`Settings > Appearance`):** Switch between `Normal`, `Large`, and `XL` across the entire interface.
- **Export JSON:** Downloads `voidcat_backup.json`. By default, **`apiKey` and `passcodeHash` are stripped**.
- **Import JSON:** Restores your tasks, sky stars, goals, and memory on a new browser or device.
- **2-Step Privacy Lock & Biometrics:** You must type your passcode **twice** to confirm so accidental typos never lock you out, and you can optionally enable fingerprint/face unlock on supported Android/WebAuthn devices. Because locking is strictly local with no server or account, there is **no "Forgot Password" reset**—always keep a recent JSON backup.
- **Tip for iOS Safari:** Install VoidCat to your Home Screen (Share > Add to Home Screen) so Safari does not evict local `IndexedDB` storage after inactivity.

---

## 12. Troubleshooting

- **"Test Connection" stops or errors:** Confirm your `Base URL`, exact `Model ID`, API key validity, and (for Gemini inside Iran) an active VPN. Local Ollama users must enable CORS or run through VoidCat's local Express server.
- **Mic stops early or prints garbled text:** Switch from Browser Web Speech to the optional offline `tinyasr` pack in **Settings > Timer**, and verify microphone permissions.
- **Which Android APK should I install?** Install the single **`VoidCat-android-universal-release.apk`** — it works across modern `arm64-v8a`, older `armeabi-v7a`, and `x86_64` devices with zero duplicate files.
- **No sound / no notifications / Android notification channel:** Check browser site permissions, OS Do Not Disturb, and the `VoidCat Reminders` channel inside Android App Info > Notifications; in-app sound defaults to off. On Web/PWA, keep a tab open for live alerts (or install Android/Desktop builds for background scheduling).
- **Forgot local passcode?** VoidCat has no server-side reset. Clear app storage (or reinstall) and restore from your `voidcat_backup.json`.
- **Want to report a bug?** Open an issue at [github.com/mbndCoder/VoidCat](https://github.com/mbndCoder/VoidCat).
