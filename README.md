<div align="center">

<img src="public/pwa-192x192.png" alt="VoidCat icon" width="88" />

# VoidCat

**A single-card action workbench with an honest, anti-sycophantic AI mirror.**

One card on screen. Zero streaks. Zero charts. Zero fake hype. Local-first, open-source, and usable offline.

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GNU%20AGPL--3.0--or--later-d97706?style=flat-square" alt="License: GNU AGPL-3.0-or-later" /></a>
  <img src="https://img.shields.io/badge/storage-local--first%20IndexedDB-18181b?style=flat-square" alt="Local-First IndexedDB" />
  <img src="https://img.shields.io/badge/AI-Free%20Demo%20%2B%20BYOK-18181b?style=flat-square" alt="Free Demo and BYOK Provider-Agnostic" />
  <img src="https://img.shields.io/badge/languages-13%20(RTL%20%2B%20LTR)-18181b?style=flat-square" alt="13 Languages" />
  <img src="https://img.shields.io/badge/ads%20%26%20telemetry-zero-18181b?style=flat-square" alt="Zero Ads and Telemetry" />
  <a href="https://github.com/mbndCoder/VoidCat/actions/workflows/ci.yml"><img src="https://github.com/mbndCoder/VoidCat/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
</p>

<p>
  <strong><a href="https://voidcat.mbnd.ir">Open Web App (voidcat.mbnd.ir)</a></strong>
  &nbsp;·&nbsp;
  <strong><a href="https://voidcat.mbnd-coder.workers.dev/">Global Mirror (workers.dev)</a></strong>
  &nbsp;·&nbsp;
  <strong><a href="README.fa.md">🇮🇷 نسخه فارسی (Persian README)</a></strong>
  &nbsp;·&nbsp;
  <a href="GUIDE.md">Usage Guide</a>
  &nbsp;·&nbsp;
  <a href="RULES.md">Rules &amp; Safety</a>
  &nbsp;·&nbsp;
  <a href="PRIVACY.md">Privacy Policy</a>
</p>

<p>
  <a href="https://mbnd.ir/coffee">
    <img src="docs/assets/btn_coffee_en.png" alt="Buy Me a Coffee" width="248" />
  </a>
</p>

<br />

<img src="docs/assets/voidcat_hero_en.png" alt="VoidCat hero showcase across Void dark and Clay light modes" width="100%" />

</div>

<br />

> **What makes VoidCat unusual:** Most productivity apps keep you inside the app with dashboards, XP, streaks, and glowing badges. Most AI assistants agree with whatever makes you feel comfortable in the moment. VoidCat does the opposite. It shows one concrete card at a time, hides the rest, refuses to flatter avoidance, and tries to get you off the screen into real-world action. Open it and start immediately via the **built-in Free Daily Demo** (`8` AI turns/day, zero signup, zero API key) or **Offline (Manual Mode)** — add your own free API key (`BYOK`) anytime for unlimited use.

---

<p align="center">
  <sub>
    <a href="#launch-film">Launch Film</a> ·
    <a href="#mechanisms">Mechanisms</a> ·
    <a href="#science">Research Principles (29 refs)</a> ·
    <a href="#faq">FAQ</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#downloads">Downloads</a>
  </sub>
</p>

---

<a id="launch-film"></a>

## Launch Film

Click the preview below to watch the optimized 1080p launch film (`1.5 MB`, `24s`, organic room-foley audio, zero music). For a full real-time desktop walkthrough GIF showing Brain Dump, Critical Shield, Shredder, Black Hole, and live Void chat, open the [Usage Guide](GUIDE.md#desktop-demo).

<div align="center">
  <a href="docs/assets/voidcat_launch_en.mp4">
    <img src="docs/assets/voidcat_launch_preview.gif" alt="VoidCat launch film preview (click for 1080p MP4 with organic audio)" width="100%" />
  </a>
  <br />
  <sub><a href="docs/assets/voidcat_launch_en.mp4">Open full 1080p MP4 (1.5 MB · stereo foley · zero music)</a> · <a href="GUIDE.md#desktop-demo">See full interactive desktop demo GIF in Guide</a></sub>
</div>

---

## Void & Clay Themes + Character States

<div align="center">
  <img src="docs/assets/voidcat_desktop_themes_en.png" alt="Void dark and Clay light desktop focus tunnel side by side" width="100%" />
  <br />
  <sub>Void (pure matte black #000000) on the left · Clay (warm matte paper #E6E1D6) on the right · Auto mode follows OS preference</sub>
</div>

<br />

<div align="center">
  <img src="docs/assets/voidcat_states_loop.gif" alt="VoidCat six real interface states" width="88%" />
  <br />
  <sub>Six real state sprites: Idle · Thinking · Shredder · Resting · Offline / Yarn Error · Hibernation</sub>
</div>

---

## Screenshots Gallery

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/assets/store/store_01_focus_void.png" alt="Focus tunnel Void dark" /><br /><sub>Single-Card Tunnel (Void)</sub></td>
    <td align="center" width="33%"><img src="docs/assets/store/store_02_clay_daylight.png" alt="Focus tunnel Clay light" /><br /><sub>Daylight Reading Mode (Clay)</sub></td>
    <td align="center" width="33%"><img src="docs/assets/store/store_03_brain_dump.png" alt="Brain Dump screen" /><br /><sub>Free-Form Brain Dump</sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/assets/store/store_04_void_chat.png" alt="Void popup chat" /><br /><sub>Void Sounding Board Popup</sub></td>
    <td align="center" width="33%"><img src="docs/assets/store/store_05_offline.png" alt="Offline manual mode" /><br /><sub>Deadlock-Free Offline Queue</sub></td>
    <td align="center" width="33%"><img src="docs/assets/store/store_06_my_sky.png" alt="My Sky stars view" /><br /><sub>My Sky (Zero Scores)</sub></td>
  </tr>
</table>

---

## Why VoidCat Exists

A growing number of people do not fail because they lack a fancier list app. They stall because modern productivity software multiplies the exact friction they are trying to escape:

- Twenty visible rows trigger decision paralysis before minute one.
- Red "Overdue" tags and broken streak counters turn a hard Tuesday into shame, which feeds avoidance.
- Gamified rewards (XP, badges, confetti, leveling pets) hand out dopamine before real work happens and train your brain to chase app ticks instead of real output.
- Default AI chatbots over-validate feelings and excuses, quietly nodding along when someone talks themselves into giving up.

VoidCat is built as a **temporary cast, not a permanent cage**. The goal is clarity, honest action matched to real energy, and closing the app to live your day.

---

## Why Every Detail Is Deliberate

VoidCat looks deceptively minimal on the surface because the complexity lives underneath—deliberately protecting attention instead of dumping widgets on screen:

- **Why Void is a tired-eyed cat head (and nothing more):** No bouncy body, no begging animations, no crying pet guilt when you miss a day. Neutral amber eyes acknowledge reality calmly without triggering rejection sensitivity or fake emotional attachment.
- **Built for real cognitive friction—not just one diagnosis:** Whether you navigate ADHD executive dysfunction, depression or persistent low motivation (anhedonia), chronic pain/migraine/disability, anxiety/rumination loops, perfectionism, habit urges—or you are simply an everyday person tired of noisy 20-row lists—VoidCat adapts step size, pacing, and tone to your actual reality (`<user_truth>`).
- **Honest about who it is *not* for:** It is intentionally *not* a team Kanban tool, *not* a gamified XP/streak game, and *not* a medical/clinical replacement. If you prefer bright charts and confetti rewards, VoidCat will feel deliberately restrained.
- **Guardrails in deterministic code, not just prompt wishes:** AI models can slip; VoidCat enforces critical invariants directly in TypeScript (`src/core/logic.ts`)—never auto-marking tasks Done, protecting manual memory lines read-only, filtering absurd jokes, rescuing up to 40 tasks in chaotic brain dumps, and promoting unambiguous real-world stakes (`CRITICAL`) even on lite models.

---

## Who It Is For (and Who It Is Not For)

**Built for:**
- People dealing with decision paralysis, burnout, low mood, persistent low motivation (anhedonia), ADHD-style executive friction, or obsessive planning loops.
- People with chronic pain, migraine, disability, or neurodivergence who need an assistant that actually adapts sentence length, pace, and task size to their real constraints (`<user_truth>`).
- Students, engineers, writers, freelancers, and everyday people tired of noisy multi-column planners.
- Privacy-minded users who refuse mandatory cloud accounts, behavioral tracking, or vendor lock-in.

**Not built for:**
- Teams needing shared Kanban boards, Gantt charts, velocity metrics, or project dependencies across colleagues.
- People who enjoy streaks, XP bars, leaderboards, virtual pets begging for attention, or loud celebratory animations.
- Users looking for a replacement for a licensed doctor, psychologist, or crisis service. (See [RULES.md](RULES.md) for clinical boundaries and crisis hotlines.)

---

<a id="mechanisms"></a>

## Core Mechanisms

| Mechanism | What It Does | Why It Exists |
|---|---|---|
| **Single-Card Blinder** | Shows strictly 1 active task card at a time; hides the rest in a quiet queue. | Stops working-memory overload and visual shopping between tasks. |
| **Brain Dump + Battery Bar** | Accepts messy prose, commas, or voice notes, then pairs them with a honest energy rating (default `50%`). | Externalizes mental clutter without forcing structured forms first. |
| **Recursive Shredder** | Breaks any intimidating card into 3 tiny sequential physical micro-steps, recursively to any depth. | Lowers activation energy when starting feels impossible. |
| **Black Hole + Critical Shield** | Drops `NORMAL` items instantly with Undo. Bounces `CRITICAL` commitments (exams, bills, meds, hard deadlines) until you give a real reason. | Makes intentional dropping guilt-free while protecting stakes that genuinely bite back. |
| **Honest Timer Modes** | Timestamp-backed ascending stopwatch (`Date.now() - startedAt`) or fully customizable Pomodoro, optional Stealth mode, and `2`-minute break overtime grace. | Mobile sleep never resets elapsed time; earned rest is tied to real work, not empty ticks. |
| **Anti-Sycophancy Void Popup** | Chat, swap, add, edit, defer, or schedule across 13 languages, dialects, and transliterations. Auto-closes cleanly after direct mutations. | Replaces both bullying sergeants and flattering "yes-man" chatbots with an honest peer mirror. |
| **Quick-Swipe Honesty Check** | Calmly notices when a long task is checked off seconds after appearing or without realistic timer effort. | Catches autopilot lying without insults or fake points. |
| **Urge Surfing (10-Min Wave)** | Optional wave countdown plus concrete replacement action for distraction impulses. | Rides out craving spikes instead of relying on willpower bans. |
| **Temporary Nap vs. Full End-Day Autopsy** | Pause midday without losing state, or close the day with a sharp, proportional reflection and clean slate for tomorrow. | Stops unfinished-task debt from piling up across weeks. |
| **Day-7 Weekly Autopsy** | After 7 distinct calendar days, synthesizes recurring friction patterns internally and asks one concrete shift question. | Surfaces multi-day habits you miss in single-day snapshots. |
| **My Sky (Zero Numbers)** | Each closed day becomes a calm star on a scrollable night horizon (`1,200+` stars with viewport culling). No scores, no streaks, no red gaps. | Shows continuity without punishing a missed day. |
| **Unified Living Memory & Separate Reminders** | Keeps enduring name, constraints, and goals in Memory (`Settings > Memory & Data`, manual lines locked read-only, jokes filtered out) while storing future reminders strictly in a dedicated `Settings > Reminders` tab (`db.reminders`, auto-deleted upon firing as a persistent task card). | Stops the assistant from forgetting context, polluting memory with past errands, or cluttering today's queue with future cards. |
| **Deadlock-Free Offline Mode + Ghost Sync** | Direct manual queue, shredder, add, critical defer, and urge pause with zero network dependency. Syncs a quiet summary when AI returns. | Bad internet or missing keys never trap you mid-day. |
| **Optional `tinyasr` Offline Speech (All Platforms)** | In-app voice input uses only the optional one-time quantized `tinyasr` v10 WASM pack (`~30–38 MiB`, all 13 languages) with CacheStorage + IndexedDB persistence. Desktop builds (Linux/Windows/macOS) capture 16 kHz PCM natively via Rust `cpal`, bypassing broken AppImage GStreamer bundles and WebView quirks. | Zero cloud audio uploads, zero missing-mic AppImage errors, works offline everywhere. |
| **Live Multi-Calendar Clock** | Reads exact device clock, timezone, and weekday across Gregorian, Shamsi (Solar Hijri), and Qamari (Lunar Hijri) when relevant. | Makes "push to Thursday 5pm" or "in 3 days at 17:00" mathematically exact. |
| **Three-Strike Mirror & Minimalist Trap** | Detects cards skipped/deferred 3+ times or tiny low-stakes tasks shielding a stalled `CRITICAL` item, then names the friction directly without mockery. | Exposes chronic procrastination patterns hidden inside "busy" days. |
| **20-Day Stagnant Project Review & Analysis-Loop Signal** | Flags projects untouched for 20+ days (keep, archive, or delete) and spots 5+ chat turns with zero verified work during ordinary avoidance. | Clears dead commitments and breaks endless talking-instead-of-starting loops. |
| **Adaptive Return Gate, Emergency Freeze & Copyable Payload** | Skips friction on short same-day breaks (`<3h`); shows exact elapsed time (`days/hours/minutes`), real verified work summary, star preview, and active `dayCutoffHour` when `>=3h`; auto-rolls over cleanly past your circadian cutoff; supports emergency freezes and optional `copyable_payload` text. | Real-world interruptions never leave broken states, static "over 2 hours" labels, or fake stars. |
| **Critical Pre-Reminders, Multi-Tab Sync & Persistence** | Schedules `15`-minute advance reminders on long-horizon `CRITICAL` deferrals, syncs open tabs via `BroadcastChannel`, and requests `navigator.storage.persist()` with a local-only `AppErrorBoundary`. | Protects deadlines and prevents lost progress across tabs or phone restarts. |
| **Confirmation Safety Gates** | AI can never mark a task Done. Unsolicited `void_active`, `delete_queued`, `clear_non_critical_queue`, or `defer_active` calls convert to one-tap confirmation cards (with date/time shown). | Defense-in-depth in code so a lighter model never silently wipes your work when you report pain. |
| **Hidden Eisenhower × 80/20 & Parked Critical** | Deterministically sorts `boot_up` and `next_task` queues by Eisenhower × Battery (breaking low-battery `<= 30%` ties toward shorter starter steps); parks `CRITICAL` items safely at day close; and schedules OS notifications with Gregorian/Jalali/Hijri & 12h/24h controls across Android background alarms, Tauri Rust scheduler, and open Web tabs (catching up missed reminders on reopen). | Important work surfaces first, low-energy starts stay doable, and future events alert reliably. |
| **Zombie Timer (`>180m`) & Return Recalibration (`35m+`)** | Flags timers left running past 3 hours to ask real worked minutes; offers a calm energy check and 2-minute bridge step after extended leisure. | Keeps logged effort honest without penalizing real life interruptions. |
| **Custom Style Firewall, Localized Digits & Full App Control** | Adjusts Void's tone without weakening honesty; normalizes Persian/Arabic/Latin digits; executes explicit consent-bound `app_actions` (battery, theme, language, font scale, timer mode, cutoff hour, sound, stealth, offline, views); includes a one-tap free API key guide link in Settings. | Smooth everyday ergonomics across languages, devices, and user preferences. |
| **Readable Text Scale, 2-Step Lock & Biometrics** | Offers `Normal / Large / XL` app text scale, two-step confirmed local passcode (no forgot-password backdoor), and native fingerprint/face unlock on supported devices. | Accessible reading on small phones and safer local privacy without accounts. |
| **Live Background Timer, Gentle Alerts & True Fullscreen** | Android runs a native chronometer foreground service (`VoidCatTimerService`, honey-amber `#E59A46`) that keeps ticking live even when WebView is backgrounded, delivers gentle chimes (`voidcat_reminders_v3`, `voidcat_gentle.wav`, full-color expanded `largeIcon`) plus silent overrun nudges (`voidcat_soft_nudges`), supports hours+minutes standby intervals, and keeps the **entire app** fullscreen in Stealth Focus Mode. | Accurate background focus tracking, reliable reminders across all 13 locales, and distraction-free full-screen execution. |
| **Chat-Aware Next Step, 24h Smart Rollover & Unified Stars** | Asking Void for the next task reads real user chat turns only (ignoring prior `next_task` prompts and tracking `already_suggested_do_not_repeat`) plus honesty telemetry (`verified` vs `rapid_unverified`, 5-minute grace window on `≥7m` tasks). Sessions roll over adaptively across **all 24 hours** using circular mean math (handling early sleepers, night owls, and shift workers alike, plus a custom matte 24h manual picker). Both manual End Day and auto rollover plot stars **strictly** for verified work. | Prevents fake praise, never repeats the last suggestion, respects every sleep rhythm across 24h, and keeps the sky honest. |
| **Long ADHD Brain Dumps (Up to 40 Tasks) & Lite-Model `CRITICAL` Rescue** | Dumping 20–30+ messy tasks preserves **every distinct item** (AI extraction + deterministic `supplementMissingBrainDumpTasks` safety net, zero 7-card cap) while the UI stays strictly single-card calm. Unambiguous real-world stakes (exams, bills, taxes, medicine, flights, deadlines, outages) are preserved as `CRITICAL` even when smaller/lite AI models forget. | Nothing slips through chaotic brain dumps and real deadlines stay protected. |
| **3-Slice Real Shredder & GPU-Only Continuity Motion** | Shredding slices the **actual active card content** into 3 vertical pieces matching the AI's 3 micro-steps, Black Hole sinks cards completely (`scale 0.03`), Critical cards vanish into the portal and snap back with elastic overshoot, and Done seals with an animated SVG checkmark — all GPU-composited (`transform`/`opacity`/`clip-path`, zero blur filters). | Clear physical feedback on 60/120Hz mobile WebViews with zero stutter or layout reflow. |
| **Clause-Scoped `CRITICAL` Detection & Live Clock Everywhere** | Everyday real-world stakes (bills, taxes, insurance, loans, flights, interviews, contracts, thesis defense, exams, outages, hospital/lab) trigger `CRITICAL` protection per clause — so negating one task in a brain dump never cancels urgency on another. Every AI mode receives `live_local_clock`. | Accurate protection without accidental downgrades or clock-blind replies. |

---

<a id="science"></a>

## Research-Inspired Design Principles

VoidCat is **not** a clinically trialed medical device or therapy. Its UX choices are inspired by established behavioral-science literature (and intentionally avoid pop-psychology myths such as the "21-day habit rule," literal "dopamine detox," "manifestation/frequency" claims, or debunked "ego depletion" framing):

1. **Cognitive Load Theory (Single-Card Blinder)**
   Sweller, J. (1988). *Cognitive Load During Problem Solving: Effects on Learning*. Cognitive Science, 12(2), 257–285. [doi:10.1207/s15516709cog1202_4](https://doi.org/10.1207/s15516709cog1202_4)
   Hiding secondary items protects limited working memory from extraneous visual load.

2. **Attention Residue (One Active Task + Plan to Close Loops)**
   Leroy, S. (2009). *Why is it so hard to do my work? The challenge of attention residue when switching between work tasks*. Organizational Behavior and Human Decision Processes, 109(2), 168–181. [doi:10.1016/j.obhdp.2009.04.002](https://doi.org/10.1016/j.obhdp.2009.04.002)
   Switching between unfinished items leaves cognitive residue on the prior task.

3. **Zeigarnik Open-Loop Relief via Concrete Planning (Brain Dump & Nightly Clean Slate)**
   Masicampo, E. J., & Baumeister, R. F. (2011). *Consider it done! Plan making can eliminate the cognitive effects of unfulfilled goals*. Journal of Personality and Social Psychology, 101(4), 667–683.
   Capturing unfinished tasks into an explicit, trusted plan quiets intrusive background thoughts even before execution.

4. **Behavioral Activation & Depression Meta-Analyses (Action First, With Anhedonia Calibration)**
   Dimidjian, S., et al. (2006). *Randomized trial of behavioral activation, cognitive therapy, and antidepressant medication in the acute treatment of adults with major depression*. Journal of Consulting and Clinical Psychology, 74(4), 658–670.
   Cuijpers, P., Karyotaki, E., Harrer, M., & Stikkelbroek, Y. (2023). *Individual behavioral activation in the treatment of depression: A meta-analysis*. Psychotherapy Research, 33(7), 886–897.
   Small concrete steps break avoidance cycles in ordinary stalling; when reward remains flat even *after* action (anhedonia/melancholia), VoidCat stops parroting slogans and adjusts to real capacity.

5. **Overjustification Effect & Self-Determination Theory (Zero Gamification, Zero XP)**
   Deci, E. L., Koestner, R., & Ryan, R. M. (1999). *A meta-analytic review of experiments examining the effects of extrinsic rewards on intrinsic motivation*. Psychological Bulletin, 125(6), 627–668. [doi:10.1037/0033-2909.125.6.627](https://doi.org/10.1037/0033-2909.125.6.627)
   Ryan, R. M., & Deci, E. L. (2000). *Self-Determination Theory and the Facilitation of Intrinsic Motivation, Social Development, and Well-Being*. American Psychologist, 55(1), 68–78. [doi:10.1037/0003-066X.55.1.68](https://doi.org/10.1037/0003-066X.55.1.68)
   Expected, contingent extrinsic rewards measurably undermine intrinsic motivation (`d = -0.28` to `-0.40`). VoidCat omits points, badges, and streak pressure while preserving autonomy and honest verbal feedback.

6. **Self-Efficacy Through Mastery (Earned Effort Recognition)**
   Bandura, A. (1977). *Self-efficacy: Toward a unifying theory of behavioral change*. Psychological Review, 84(2), 191–215.
   Belief in capability builds mainly from real mastery experiences, not empty slogans before work starts.

7. **Mental Contrasting & Implementation Intentions / WOOP (`if-then` Planning)**
   Gollwitzer, P. M. (1999). *Implementation intentions: Strong effects of simple plans*. American Psychologist, 54(7), 493–503.
   Gollwitzer, P. M., & Sheeran, P. (2006). *Implementation intentions and goal achievement: A meta-analysis of effects and processes*. Advances in Experimental Social Psychology, 38, 69–119 (`d = 0.65` across 94 tests). [doi:10.1016/S0065-2601(06)38002-1](https://doi.org/10.1016/S0065-2601(06)38002-1)
   Oettingen, G. (2014). *Rethinking Positive Thinking: Inside the New Science of Motivation*. Current.

8. **Ironic Process Theory (Positive Action Replacement, No "Don't Do X" Lists)**
   Wegner, D. M. (1994). *Ironic Processes of Mental Control*. Psychological Review, 101(1), 34–52. [doi:10.1037/0033-295x.101.1.34](https://doi.org/10.1037/0033-295x.101.1.34)
   Direct thought/behavior suppression activates the very cue you try to avoid. VoidCat frames cards as concrete positive actions rather than negative prohibitions.

9. **Urge Surfing (Brief Mindfulness Craving Delay)**
   Bowen, S., & Marlatt, A. (2009). *Surfing the urge: Brief mindfulness-based intervention for college student smokers*. Psychology of Addictive Behaviors, 23(4), 666–671. [doi:10.1037/a0017127](https://doi.org/10.1037/a0017127)

10. **Ultradian Cycles, Micro-Breaks & Sleep Inertia (Earned Recovery Sizing)**
    Kleitman, N. (1982). *Basic rest-activity cycle: 22 years later*. Sleep, 5(4), 311–317.
    Albulescu, P., et al. (2022). *Give me a break! A systematic review and meta-analysis on the efficacy of micro-breaks for increasing well-being and performance*. PLOS ONE (22 samples, `N = 2,335`; significant gains in vigor `d = 0.36` and fatigue reduction `d = 0.35`).
    Tassi, P., & Muzet, A. (2000). *Sleep inertia*. Sleep Medicine Reviews, 4(4), 341–353. [doi:10.1053/smrv.2000.0098](https://doi.org/10.1053/smrv.2000.0098)

11. **ACT Psychological Flexibility (Values Over Mood)**
    Hayes, S. C., Luoma, J. B., Bond, F. W., Masuda, A., & Lillis, J. (2006). *Acceptance and Commitment Therapy: Model, Processes and Outcomes*. Behaviour Research and Therapy, 44(1), 1–25. [doi:10.1016/j.brat.2005.06.006](https://doi.org/10.1016/j.brat.2005.06.006)

12. **Real-World Habit Automaticity (Why We Drop the "21-Day" Myth)**
    Lally, P., van Jaarsveld, C. H. M., Potts, H. W. W., & Wardle, J. (2010). *How are habits formed: Modelling habit formation in the real world*. European Journal of Social Psychology, 40(6), 998–1009 (`median = 66 days`, range `18–254`; one missed day does not reset habit progress). [doi:10.1002/ejsp.674](https://doi.org/10.1002/ejsp.674)

13. **Dopamine Reward Prediction Error (No Pre-Work Fake Praise)**
    Schultz, W., Dayan, P., & Montague, P. R. (1997). *A neural substrate of prediction and reward*. Science, 275(5306), 1593–1599. [doi:10.1126/science.275.5306.1593](https://doi.org/10.1126/science.275.5306.1593)
    Reward signaling tracks prediction errors tied to real outcomes, which supports reserving recognition for genuine completed effort rather than handing out cheers before work starts.

14. **Rumination vs. Concrete Action & Process Simulation**
    Nolen-Hoeksema, S., Wisco, B. E., & Lyubomirsky, S. (2008). *Rethinking rumination*. Perspectives on Psychological Science, 3(5), 400–424. [doi:10.1111/j.1745-6924.2008.00088.x](https://doi.org/10.1111/j.1745-6924.2008.00088.x)
    Pham, L. B., & Taylor, S. E. (1999). *From thought to action: Effects of process- versus outcome-based mental simulations on performance*. Personality and Social Psychology Bulletin, 25(2), 250–260. [doi:10.1177/0146167299025002010](https://doi.org/10.1177/0146167299025002010)
    Passive abstract analysis worsens stalling, while concrete step-by-step process planning lowers anxiety and improves execution.

15. **Social Isolation, Emotional Dysregulation & Paradoxical Intention**
    Holt-Lunstad, J., Smith, T. B., Baker, M., Harris, T., & Stephenson, D. (2015). *Loneliness and social isolation as risk factors for mortality: a meta-analytic review*. Perspectives on Psychological Science, 10(2), 227–237. [doi:10.1177/1745691614568352](https://doi.org/10.1177/1745691614568352)
    Why Void refuses to act as a substitute for human relationships and points gently back to real peers when users pull away.
    Frankl, V. E. (*Paradoxical Intention*, logotherapy): self-detachment and dropping frantic control battles ease anxious loops without preachy lecturing.
    *Rejection sensitivity note:* "Rejection Sensitive Dysphoria (RSD)" is a descriptive clinical construct popularized in ADHD care (not an official DSM-5/DSM-5-TR diagnosis); it informs VoidCat's calm neutral face and absence of shaming alerts.

16. **Fresh Start Effect (Clean Morning Horizon)**
    Dai, H., Milkman, K. L., & Riis, J. (2014). *The Fresh Start Effect: Temporal Landmarks Motivate Aspirational Behavior*. Management Science, 60(10), 2563–2582. [doi:10.1287/mnsc.2014.1901](https://doi.org/10.1287/mnsc.2014.1901)
    Closing each session cleanly creates a psychological reset rather than dragging stale overdue debt into the next day.

17. **Planning Fallacy (Estimated vs. Real Time)**
    Buehler, R., Griffin, D., & Ross, M. (1994). *Exploring the "planning fallacy": Why people underestimate their task completion times*. Journal of Personality and Social Psychology, 67(3), 366–381. [doi:10.1037/0022-3514.67.3.366](https://doi.org/10.1037/0022-3514.67.3.366)
    Why Void pairs task estimates with a real pause-aware timestamped stopwatch and honest duration comparisons.

18. **Shame vs. Guilt (Separating the Slip from the Person)**
    Tangney, J. P., Stuewig, J., & Mashek, D. J. (2007). *Moral Emotions and Moral Behavior*. Annual Review of Psychology, 58, 345–372. [doi:10.1146/annurev.psych.56.091103.070145](https://doi.org/10.1146/annurev.psych.56.091103.070145)
    Identity-level shame drives hiding and avoidance, whereas behavior-level honest feedback supports repair and forward motion.

19. **Goal Progress Monitoring Reactivity**
    Harkin, B., et al. (2016). *Does monitoring goal progress promote goal attainment? A meta-analysis of the experimental evidence*. Psychological Bulletin, 142(2), 198–229. [doi:10.1037/bul0000025](https://doi.org/10.1037/bul0000025)
    Plain factual monitoring (stopwatch + nightly review) boosts follow-through without requiring points, leaderboards, or streak shaming.

20. **Premature Sense of Completeness (Why We Skip Public Goal Hype)**
    Gollwitzer, P. M., Sheeran, P., Michalski, V., & Seifert, A. E. (2009). *When intentions go public: Does social reality widen the intention-behavior gap?* Psychological Science, 20(5), 612–618. [doi:10.1111/j.1467-9280.2009.02336.x](https://doi.org/10.1111/j.1467-9280.2009.02336.x)
    Announcing identity goals or consuming motivational hype feels like progress prematurely and reduces real follow-through.

21. **Effort-Reward Imbalance (Exhaustion Is Not Always Laziness)**
    Siegrist, J. (1996). *Adverse health effects of high-effort/low-reward conditions*. Journal of Occupational Health Psychology, 1(1), 27–41. [doi:10.1037/1076-8998.1.1.27](https://doi.org/10.1037/1076-8998.1.1.27)
    Explains why sustained work with no meaningful reward produces deep biological resistance, not moral failure.

22. **Effort Justification & Sunk-Cost Dissonance (Zero Lock-In)**
    Aronson, E., & Mills, J. (1959). *The effect of severity of initiation on liking for a group*. Journal of Abnormal and Social Psychology, 59(2), 177–181. [doi:10.1037/h0047195](https://doi.org/10.1037/h0047195)
    People defend bloated paid planners and courses to justify what they spent. VoidCat stays free, open-source, and easy to leave.

23. **Optimal Arousal / Yerkes-Dodson Law (Micro-Dosing the Future)**
    Yerkes, R. M., & Dodson, J. D. (1908). *The relation of strength of stimulus to rapidity of habit-formation*. Journal of Comparative Neurology and Psychology, 18(5), 459–482. [doi:10.1002/cne.920180503](https://doi.org/10.1002/cne.920180503)
    Steady small steps keep activation manageable instead of letting distant deadlines detonate into last-minute panic.

24. **Why We Reject Ego Depletion & AI Sycophancy**
    Hagger, M. S., Chatzisarantis, N. L. D., et al. (2016). *A Multilab Preregistered Replication of the Ego-Depletion Effect*. Perspectives on Psychological Science, 11(4), 546–573. [doi:10.1177/1745691616652873](https://doi.org/10.1177/1745691616652873)
    Cheng, M., Lee, C., Khadpe, P., Yu, S., Han, D., & Jurafsky, D. (2025). *Sycophantic AI Decreases Prosocial Intentions and Promotes Dependence*. [arXiv:2510.01395](https://arxiv.org/abs/2510.01395) (across 11 models, AI affirmed user actions 50% more than humans do).
    Iftikhar, Z., et al. / Brown University (2025–2026). *Ethical risks of LLM chatbots acting as therapists* (15 practitioner-identified violations across over-validation, deceptive empathy, contextual blindness, bias, and crisis handling).
    Neff, K. (2021). *Fierce Self-Compassion*. Harper Wave (separating compassionate accountability from complacency and self-indulgence).
    Linehan, M. (DBT Validation + Change Dialectic): validating emotional reality without validating maladaptive behavior or permanent helplessness.

25. **Flow Protection & Interruption Cost (Quiet Overrun Nudge, Zero Blocking Popups)**
    Csikszentmihalyi, M. (1990). *Flow: The Psychology of Optimal Experience*. Harper & Row.
    Mark, G., Gudith, D., & Klocke, U. (2008). *The Cost of Interrupted Work: More Speed and Stress*. Proceedings of CHI 2008, 107–110. [doi:10.1145/1357054.1357072](https://doi.org/10.1145/1357054.1357072)
    Why crossing `max(2x estimate, estimate + 10m)` shows only a quiet inline amber cue under the timer (plus one silent OS ping when backgrounded) instead of interrupting deep flow with a modal dialog.

26. **Circadian Process S & Social Jetlag (Adaptive Day Cutoff)**
    Borbély, A. A. (1982). *A two process model of sleep regulation*. Human Neurobiology, 1(3), 195–204.
    Wittmann, M., Dinich, J., Merrow, M., & Roenneberg, T. (2006). *Social Jetlag: Misalignment of Biological and Social Time*. Chronobiology International, 23(1–2), 497–509. [doi:10.1080/07420520500545979](https://doi.org/10.1080/07420520500545979)
    Biological days rarely flip neatly at `00:00`. VoidCat defaults to `04:00`, learns your real closing hour across **all 24 hours** using circular mean math (handling early sleepers, night owls, and shift workers alike), protects active timers with a `90m` idle guard, and exposes a custom matte 24h `dayCutoffHour` picker.

27. **Perceptual Motion Continuity & Spatial Affordance**
    Tversky, B., Morrison, J. B., & Betrancourt, M. (2002). *Animation: can it facilitate?* International Journal of Human-Computer Studies, 57(4), 247–262. [doi:10.1006/ijhc.2002.1017](https://doi.org/10.1006/ijhc.2002.1017)
    Each card gesture uses GPU-only `transform`, `opacity`, and `clip-path` transitions that mirror the real operation (3 clipped slices matching 3 shredded micro-steps, full event-horizon sink for discard, elastic spit-back for protected Critical cards).

28. **Readable Default Typography & Touch Target Ergonomics**
    Legge, G. E., & Bigelow, C. A. (2011). *Does print size matter for reading? A review of findings from vision science and typography*. Journal of Vision, 11(5):8. [doi:10.1167/11.5.8](https://doi.org/10.1167/11.5.8)
    Fitts, P. M. (1954). *The information capacity of the human motor system in controlling the amplitude of movement*. Journal of Experimental Psychology, 47(6), 381–391. [doi:10.1037/h0055392](https://doi.org/10.1037/h0055392)
    Why VoidCat ships with a generous default font scale (`17.25px` root, scaling up to `20px`), `≥44px` tap targets, safe top-down scrolling (`my-auto` instead of flex-clipping `justify-center`) so bottom actions stay reachable in landscape and long nightly reviews, and window-scoped pointer+touch drag handling.

29. **Temporal Motivation Theory (Present Bias) & Temptation Bundling**
    Steel, P. (2007). *The nature of procrastination: A meta-analytic and theoretical review of quintessential self-regulatory failure*. Psychological Bulletin, 133(1), 65–94 (impulsiveness correlation with procrastination `r = 0.41`, `K = 22`). [doi:10.1037/0033-2909.133.1.65](https://doi.org/10.1037/0033-2909.133.1.65)
    Milkman, K. L., Minson, J. A., & Volpp, K. G. M. (2014). *Holding the Hunger Games hostage at the gym: An evaluation of temptation bundling*. Management Science, 60(2), 283–299. [doi:10.1287/mnsc.2013.1784](https://doi.org/10.1287/mnsc.2013.1784)
    Distant goals lose motivational pull to immediate friction, so Void pulls the finish line into the present with one concrete visible boundary (plus optional natural pairing with zero fake rewards), pairs time estimates with setup/switching friction (see #17), ties scheduled future steps to concrete times or physical triggers (see #7), and breaks low-battery (`<= 30%`) queue ties toward shorter starter steps.

> **Honest note on AI model quality:** Void's real-world quality depends heavily on the AI model you connect. Stronger models handle messy brain dumps, subtle pushback, and multilingual tone well; smaller, weaker, or overloaded free-tier models can miss items, hallucinate, misclassify priority, or wobble on nuance. That is why hard safety rules (never auto-marking Done, blocking unsolicited deletions/deferrals on pain reports, filtering jokes out of memory, and supplementing missed brain-dump clauses) live in deterministic TypeScript code in `src/core/logic.ts` rather than trusting prompt text alone.

---

## How VoidCat Compares

| Tool | What It Gets Right | Where VoidCat Differs |
|---|---|---|
| **Todoist / Notion / Linear** | Full databases, team projects, views | Built to manage many projects in view; VoidCat hides lists and optimizes solo execution of one step. |
| **Bullet Journal (paper)** | Frictionless brain dump, tactile calm | Excellent companion for deep long-form reflection; VoidCat handles live shredding, timers, dynamic rescheduling, and honest pushback digitally. |
| **Finch / Duolingo** | Warm companion habit hook | Relies on streaks, XP, cute guilt, and emotional attachment; VoidCat stays neutral, scoreless, and encourages real-world exit. |
| **Goblin.tools** | Breaking big tasks down | Separate Swiss-army tool tabs; VoidCat integrates recursive shredding, timers, memory, and scheduling inside one card flow. |
| **Clear / mostly / TaskDumpr** | Quiet minimal UI, brain dump | Static lists without adaptive energy sizing, critical shield, honest timer checks, or anti-sycophancy dialogue. |
| **Generic AI Chatbots** | Fluent conversation | Default RLHF weights over-validate excuses (~50% more than humans) and lose track of your tasks, clocks, and manual constraints. |

---

<a id="faq"></a>

## Frequently Asked Questions (FAQ)

<details>
<summary><strong>Why are there no charts, progress bars, scores, or streaks?</strong></summary>

Two reasons. First, expected extrinsic rewards and numeric scoring undermine intrinsic motivation (Deci, Koestner & Ryan, 1999). Second, a single broken streak triggers the "what-the-hell effect" and turns a normal bad day into quitting for a week. Research on real-world habit formation (Lally et al., 2010) shows missing one day does not materially derail progress. **My Sky** keeps continuity visible as quiet stars without turning your life into a scorecard.
</details>

<details>
<summary><strong>Why is Void blunt instead of endlessly comforting?</strong></summary>

Because sycophantic comfort traps people inside avoidance. Cheng et al. (2025) measured 11 frontier models validating user actions 50% more often than humans do. If you tell a typical chatbot "I am trash, I will just eat and sleep forever," it often nods along and says "that is totally valid, zero pressure." VoidCat separates human worth from behavior: it will never insult you, and it will never pretend giving up on yourself is a healthy deal.
</details>

<details>
<summary><strong>Wait, if Void pushes back, will it bully me when I am sick or depressed?</strong></summary>

No. VoidCat explicitly distinguishes acute illness, chronic pain, disability, migraine, grief, and persistent flatness (anhedonia) from ordinary avoidance. When reward stays absent even *after* finishing tasks, Void drops the "motivation follows action" slogan immediately. Deterministic code guards in `src/core/logic.ts` also block silent task deletion or rescheduling when you report pain without asking to move the card.
</details>

<details>
<summary><strong>Why does VoidCat NOT replace a doctor, yet does NOT tell me "go see a specialist" every time I feel sad?</strong></summary>

The legal and clinical limit lives once and plainly in [RULES.md](RULES.md) and [PRIVACY.md](PRIVACY.md). Repetitive "go see a doctor, I am just an app" disclaimers shut the door on users who are already overwhelmed or exhausted. Void reserves crisis redirection strictly for active self-harm, suicide, or immediate danger (`123`/`115` in Iran, `988` US/Canada, `112` EU, `findahelpline.com`).
</details>

<details>
<summary><strong>Why does Void never tell me to go to sleep late at night?</strong></summary>

Not everyone lives on a 9-to-5 schedule. Shift workers, students, night owls, and people in crisis hate unsolicited "it's 2 AM, go to bed!" nagging. Void only discusses sleep or saves a sleep rhythm if you bring it up yourself and confirm it.
</details>

<details>
<summary><strong>Why are sound and vibration off by default?</strong></summary>

Loud chimes, confetti, and haptics hijacked by productivity apps mimic casino feedback loops. In-app sound defaults to off (enable optionally in Settings > Timer), and haptic toggles were removed where browser support was unreliable.
</details>

<details>
<summary><strong>Why does VoidCat have Reminders if it intentionally hides the queue?</strong></summary>

Because hiding your queue solves **decision paralysis**, but hiding hard external clocks creates **time blindness** — especially for ADHD (forgetting medicine, bills, exams, or appointments while hyper-focused on one card). VoidCat's dedicated **Reminders** tab (`Settings > Reminders`, plus natural-language detection in Brain Dump and Void Chat) stays strictly faithful to the zero-guilt philosophy: future reminders **never** sit in today's queue or pile up as red "Overdue" debt. The moment a reminder's time arrives (including when closed on Android/Desktop), it auto-deletes from Reminders and becomes one real persistent task card — and reminders with urgent stakes (medicine, bills, exams, doctor, deadlines) automatically inherit `CRITICAL` protection so they aren't accidentally dropped.
</details>

<details>
<summary><strong>Do I need my own API key (BYOK) to try VoidCat?</strong></summary>

No. VoidCat automatically starts with a **built-in Free Daily Demo** (`8` AI turns/day per user, `150/day` global, zero signup, zero API key, powered by Cloudflare Workers AI + an atomic SQLite Durable Object limiter). You can also use **Offline (Manual Mode)** forever with zero network calls. Adding your own API key (`BYOK`) is optional and unlocks unlimited daily turns, stronger/faster models, and direct provider choice: Google Gemini, OpenAI-compatible gateways (OpenRouter, Groq, DeepSeek), Anthropic Claude, or local offline models (`Ollama` / `LM Studio`) — keeping VoidCat free, ad-free, and vendor-agnostic without subscriptions or selling data.
</details>

<details>
<summary><strong>Can I use VoidCat completely offline?</strong></summary>

Yes. Tap **Offline (Manual Mode)** on Screen Zero to jump straight into a manual single-card queue with zero network calls or timeout delays. You still have Manual Shred, Add Card, Critical Defer/Remove, Urge Pause, honest timers, My Sky, and local JSON backup. When AI returns later, Ghost Sync updates Void without wiping your session.
</details>

<details>
<summary><strong>Why is the offline voice model (<code>tinyasr</code>) an optional download instead of bundled?</strong></summary>

Each quantized `dkaraush/tinyasr` model weighs roughly `30–38 MiB`. Bundling all 13 languages inside the web app would bloat the PWA download to hundreds of megabytes and violate a clean separation with upstream `GPL-3.0-or-later` model artifacts. Downloading once inside Settings keeps the core app fast (`~588 kB` main JS bundle / `~160 kB` gzip) and lets desktop Firefox, open-source Chromium, Linux Tauri, and offline users dictate on device. *(Honest expectation: a tiny 30–38 MiB model works well for short phrases and English, but can make mistakes on fast colloquial Persian or mixed-language brain dumps — typing or your OS/keyboard dictation is often faster for long messy dumps.)*
</details>

<details>
<summary><strong>I am in Iran. How do I get a Gemini API key?</strong></summary>

Google AI Studio (`https://aistudio.google.com/apikey`) and Gemini endpoints are geo-restricted in Iran, so accessing Gemini requires an active VPN (use global browser/tool builds rather than restricted local store copies). If you prefer working without Gemini, connect any OpenAI-compatible gateway or a local model via Ollama / LM Studio.
</details>

<details>
<summary><strong>Do I still need a notebook or Bullet Journal alongside VoidCat?</strong></summary>

Different tools. A paper journal is ideal for long-form thinking, emotional processing, sketching, and screen-free reflection. VoidCat is built for execution friction: shrinking one step, timing honest focus, catching avoidance loops, and shutting down the mental queue cleanly. Using both works well when each stays in its lane.
</details>

<details>
<summary><strong>How do I know VoidCat isn't saving my jokes or overwriting my manual constraints?</strong></summary>

`manualMemoryLines` you add or edit directly in Settings are locked read-only against AI overwrites and deletions. Absurd jokes and surreal roleplay are explicitly filtered out of memory, and automated regression tests verify joke protection, memory wipes, and deletion reconciliation.
</details>

<details>
<summary><strong>Why <code>GNU AGPL-3.0-or-later</code> instead of MIT?</strong></summary>

MIT lets anyone clone VoidCat, slap a logo on it, lock changes behind a private subscription server, and never give anything back. `AGPL-3.0-or-later` guarantees that anyone distributing modified versions or hosting a modified web service must release their full source code under the same open license. See [RULES.md](RULES.md) for the plain-language breakdown.
</details>

<details>
<summary><strong>Does the Coffee button mean VoidCat has ads or paywalls?</strong></summary>

No. The link (`https://mbnd.ir/coffee`) sits quietly inside Settings > Appearance / Guide only. No popups, no AI pitches, no locked features, no tracking pixels.
</details>

<details>
<summary><strong>Can VoidCat handle 1,000+ completed days in My Sky without lagging?</strong></summary>

Yes. Automated tests verify deterministic layout, browser-safe DOM height capping, and `O(log N)` viewport culling across `1,200+` stars.
</details>

---

<a id="architecture"></a>

## Architecture Overview

<div align="center">
  <img src="docs/assets/architecture_en.svg" alt="VoidCat architecture diagram: local-first IndexedDB, deterministic core guards, offline manual mode, voice engines, and BYOK AI" width="100%" />
</div>

### Security & Engineering Highlights
- **SSRF-hardened proxy (`server.ts`):** blocks private LAN IPs, cloud metadata endpoints, embedded URL credentials, and DNS-alias wildcards while permitting DNS-resolved TUN fake-IP VPN routes. Sets `X-Frame-Options: DENY` and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` on `/api`, forces non-HTML/SVG responses on `/api/ai/proxy`, and redacts leaked secrets from errors.
- **Zero-trust AI mutations:** AI can never mark a task Done; destructive and deferring ops emitted without explicit user intent convert to confirmation cards; `MUTATION_PHASE` sorts deletes strictly before creates so delete-and-replace never turns into a blank queue.
- **Voice input honesty:** In-app voice uses **offline-only `tinyasr` WASM** across Web, Linux, Windows, macOS, Android, and iOS (tapping the mic before downloading jumps straight to Settings > Voice Pack). Online voice is cleanly left to your device or mobile keyboard.
- **Local-first & privacy boundary (honest clarity):** Your tasks, projects, reminders, stars, and memory live strictly in local `IndexedDB` with zero telemetry or ads. When you use AI, the prompt context naturally leaves your device to your chosen BYOK provider or the hosted Cloudflare Demo Worker (stay in **Offline / Manual Mode** or use local `Ollama` / `LM Studio` if you want zero cloud egress).
- **Why both `worker/` and `server.ts` exist:** `worker/index.ts` serves the production Cloudflare Workers Static Assets deployment and built-in daily-quota Free Demo AI (`/api/demo/status`, `/api/demo/dispatch`). `server.ts` is the optional local/self-hosted Express dev server and SSRF-hardened CORS proxy for BYOK custom gateways — zero runtime overlap.
- **Bundle efficiency:** Main app JS bundle is `~588 kB` (`~160 kB` gzip) with lazy-loaded Settings, Privacy, Tutorial, and Survival Sky chunks plus self-hosted variable fonts (`Plus Jakarta Sans`, `Vazirmatn`, `JetBrains Mono`) so zero external font CDNs are required.
- **Quality gate:** `npm run lint` (`tsc --noEmit`), `npm test` (`src/core/logic.test.ts`), and `npm run build` (Vite + PWA). Live status is shown in the CI badge above. *(Root docs stay in English and Persian to stay concise, while the app UI and live in-app spotlight tutorial cover all 13 languages.)*

---

<a id="quick-start"></a>

## Quick Start

**Prerequisites:** Node.js 20+

```bash
git clone https://github.com/mbndCoder/VoidCat.git
cd VoidCat
npm install
npm run dev
```

Open `http://localhost:3000`, pick your language and theme, then either add your own API key in **Settings > AI** (see [Where to Get a Free AI API Key](GUIDE.md#free-api-key), [mnfst/awesome-free-llm-apis](https://github.com/mnfst/awesome-free-llm-apis), or [open-free-llm-api/awesome-freellm-apis](https://github.com/open-free-llm-api/awesome-freellm-apis)) or enter **Offline (Manual Mode)** directly.

### Scripts

```bash
npm run lint    # TypeScript typecheck (tsc --noEmit)
npm test        # Unit & regression tests (src/core/logic.test.ts)
npm run build   # Production Vite + PWA build
```

### Optional Self-Hosted Server or Cloudflare Daily-Quota Demo

VoidCat ships with no API key (`.env.example` leaves `GEMINI_API_KEY=""`).

- **Express (`server.ts`):** copy `.env.example` to `.env.local` and set `GEMINI_API_KEY`. Never commit `.env.local`.
- **Cloudflare Workers (`worker/index.ts`, `wrangler.jsonc`):** supports **any** provider for the optional daily-quota **Free Demo AI** endpoint (`/api/demo/status`, `/api/demo/dispatch`):
  - **Built-in Cloudflare Workers AI (`env.AI`, zero API key):** bound automatically via `"ai": { "binding": "AI" }` (`10,000` free Neurons/day resetting `00:00 UTC`, default `@cf/google/gemma-4-26b-a4b-it`, accessible on Web, Android, iOS, and Desktop with CORS allowlisting and failover between `voidcat.mbnd-coder.workers.dev` and `voidcat.mbnd.ir`). Free demo replies may take 1 to 2 minutes (sometimes faster). Demo mode keeps **all VoidCat AI features enabled** and atomically refunds quota on empty/5xx/404/410 upstream responses.
  - **Any OpenAI-compatible URL** (Groq, OpenRouter, DeepSeek, Cerebras, Mistral, etc.): set `DEMO_PROVIDER=openai_compatible`, `DEMO_BASE_URL`, `DEMO_MODEL`, and secret `DEMO_API_KEY`.
  - **Gemini:** set secret `GEMINI_API_KEY` (or `DEMO_API_KEY`) and optional `DEMO_MODEL` / `DEMO_BASE_URL`.
  - **Anthropic:** set `DEMO_PROVIDER=anthropic`, `DEMO_MODEL`, and secret `DEMO_API_KEY`.
  - **Strict persistent daily caps (no manual setup):** `wrangler.jsonc` automatically provisions a **SQLite-backed Durable Object** (`DEMO_QUOTA_DO`, `DemoQuotaDurableObject`, `new_sqlite_classes` on Cloudflare Free Plan) with `DEMO_DAILY_GLOBAL_LIMIT=150` and `DEMO_DAILY_PER_USER_LIMIT=8` (code fallback if unset: `200` / `10`). Quota uses a globally strongly-consistent atomic dual bucket (signed `HttpOnly` cookie + salted SHA-256 hash of IP + UTC date), preventing isolate-memory resets (`8/8` refills) and race conditions across edge regions or domains. Forks without Durable Objects can still bind `DEMO_QUOTA_KV` as an optional fallback. Because the IP bucket prevents bypassing caps by clearing cookies, users on a **shared VPN / CGNAT IP** share that IP's daily allowance — adding your own free API key in Settings bypasses the demo cap completely.

---

## Documentation Index

| Document | English | Persian (فارسی) |
|---|---|---|
| Overview & Science | `README.md` (this file) | [README.fa.md](README.fa.md) |
| Complete Usage Guide | [GUIDE.md](GUIDE.md) | [GUIDE.fa.md](GUIDE.fa.md) |
| Rules, Safety & License | [RULES.md](RULES.md) | [RULES.fa.md](RULES.fa.md) |
| Privacy & Data Egress | [PRIVACY.md](PRIVACY.md) | [PRIVACY.fa.md](PRIVACY.fa.md) |

---

<a id="downloads"></a>

## Downloads & Platform Builds

Pre-built binaries are published on the **[GitHub Releases page](https://github.com/mbndCoder/VoidCat/releases)** (direct download, no login required). Every architecture and its exact signing status:

| Platform | Architectures / Formats | Signing Status | Notes |
|---|---|---|---|
| **Web / PWA** | `VoidCat-web-pwa.zip` (Cloudflare-ready static bundle) | HTTPS | Ready for Cloudflare Workers Static Assets (`wrangler.jsonc`) or any static host. |
| **Android** | `VoidCat-android-universal-release.apk` | **Signed** | Single universal release-signed APK (works on modern `arm64-v8a`, older `armeabi-v7a`, and `x86_64` emulators without duplicate split files). |
| **Windows** | `x64` & `arm64` (`.msi`, NSIS `.exe`) | **Unsigned** | SmartScreen may show *Unknown publisher*; click *More info → Run anyway*. |
| **Linux** | `x86_64` & `arm64` (`.AppImage`, `.deb`, `.rpm`) | Open package | Make `.AppImage` executable with `chmod +x` or install `.deb` / `.rpm`. |
| **macOS** | `arm64` (Apple Silicon) & `x64` (Intel) `.dmg` | **Unsigned / Not notarized** | First launch: right-click → *Open*, or run `xattr -cr /Applications/VoidCat.app`. |
| **iOS** | `VoidCat-ios-unsigned.ipa` | **Unsigned** | Cannot install straight from Safari; sideload via AltStore, Sideloadly, TrollStore, or Xcode re-signing. |

*(VoidCat ships with zero Apple Developer or paid Windows EV code-signing certificates because it is a free, open-source project without ads or paywalls.)*

---

## Roadmap

- **PWA (ready):** Installable web app with offline cache and Cloudflare Workers Static Assets (`wrangler.jsonc`, `public/_headers`).
- **Android (`Capacitor 9`):** Automated single universal signed release APK (`VoidCat-android-universal-release.apk`) with live background timer service, offline `tinyasr` voice pack, biometric unlock, and immersive Stealth fullscreen.
- **Desktop (`Tauri 2.0`):** Automated builds for Linux (`x86_64` & `arm64`: `.AppImage`, `.deb`, `.rpm`), Windows (`x64` & `arm64`: `.msi`, NSIS `.exe`), and macOS (`arm64` & `x64`: `.dmg`, **unsigned / not notarized**).
- **iOS (`Capacitor 9`):** Automated **unsigned** sideloadable `.ipa` (`VoidCat-ios-unsigned.ipa`).
- **Eitaa / Telegram Mini App:** Lightweight WebApp packaging planned next.

---

## Contributing

Issues, bug reports, localization improvements, and pull requests are welcome at [github.com/mbndCoder/VoidCat](https://github.com/mbndCoder/VoidCat). Please run `npm run lint`, all `logic.test.ts` tests, and `npm run build` before submitting changes, and avoid introducing ads, telemetry, gamification, or sycophantic prompt patterns.

---

## License & Support

- **License:** **GNU AGPL-3.0-or-later** ([LICENSE](LICENSE)). Free to use, study, modify, and self-host; modified versions distributed or served over a network must publish their source code under the same license.
- **Optional support:** If VoidCat genuinely helped you get unstuck, you can optionally support development below. Nothing inside the app depends on it.

<p align="center">
  <a href="https://mbnd.ir/coffee">
    <img src="docs/assets/btn_coffee_en.png" alt="Buy Me a Coffee" width="268" />
  </a>
</p>
