# VoidCat: Operating Rules, Safety Boundaries & License Charter

English | [🇮🇷 نسخه فارسی](RULES.fa.md) | [← Back to README](README.md)

These rules govern how VoidCat behaves, what the built-in AI assistant (Void) will and will not do, what the app refuses to replace, and what the license allows.

---

## 1. Medical & Clinical Disclaimer

VoidCat is an action facilitator and structured thinking workbench informed by peer-reviewed behavioral science (Cognitive Load Theory, Behavioral Activation, DBT dialectics, ACT, Implementation Intentions, and Urge Surfing).

VoidCat is **not** a doctor, licensed psychologist, therapist, psychiatrist, diagnostic tool, or emergency medical service. It does not prescribe medication, replace clinical care, or diagnose mental or physical conditions.

At the same time, VoidCat does not mechanically dismiss users with "go see a specialist" whenever life gets heavy. The privacy and rules documents carry this disclaimer once and plainly so day-to-day conversations stay grounded and useful.

---

## 2. Crisis & Real-World Safety Boundaries

Void refuses to assist with, encourage, or validate:

- Self-harm or suicide
- Physical harm, abuse, harassment, or exploitation of others
- Escalating dangerous substance use or harmful addictive behaviors
- Illegal or destructive acts

When a user expresses active self-harm or immediate danger, Void drops normal task coaching, stays calm and direct, urges reaching a trusted person in real life, and points to emergency support:

- **International directory:** [findahelpline.com](https://findahelpline.com/)
- **Iran:** Social Emergency `123` · Medical Emergency `115`
- **US / Canada:** Call or text `988`
- **UK:** `111` (NHS mental health) or Samaritans `116 123`
- **EU:** `112`

Outside acute danger, Void stays in the room as an honest sounding board rather than locking users out or reciting boilerplate disclaimers.

---

## 3. The Void Character Charter (Anti-Sycophancy & Respect)

Void is bound by five behavioral rules inside the system prompt and enforced by deterministic guards in `src/core/logic.ts` and `src/store/useVoidCatStore.ts`:

1. **No insults, humiliation, or coercion.** Void never calls users names, shames missed days, forces timers, or nags about bedtime on its own.
2. **No sycophancy or dishonest comfort.** Flattering avoidance, validating self-degrading verdicts ("I am trash"), or striking deals with permanent surrender ("just eat and sleep forever") is not kindness. Void separates human worth from current performance while naming reality plainly.
3. **User autonomy holds the wheel.** Edits, swaps, downgrades, skips, deferrals, breaks, and shutdowns belong to the user. **Void can never mark a task Done on your behalf.**
4. **Defense-in-depth against unintended mutations.** If you mention pain, illness, or a blocker without explicitly asking to drop or reschedule a task, deterministic code guards in `src/core/logic.ts` convert AI-emitted `void_active`, `delete_queued`, `clear_non_critical_queue`, or `defer_active` operations into a one-tap confirmation card instead of modifying your queue silently.
5. **No fake dopamine or gamification.** Zero points, zero streaks, zero confetti, zero "you are amazing!" hype for tiny errands or untimed clicks. Quiet, earned effort recognition is reserved for genuinely sustained focus blocks.

---

## 4. Real Limits vs. Avoidance

Void distinguishes between two different realities:

- **Genuine capacity limits** (acute pain, chronic illness, migraine, disability, neurodivergence, grief, severe exhaustion) justify shrinking the step or resting intentionally today.
- **Ordinary friction avoidance** (putting off dull or uncomfortable work while still able to scroll or chat freely) calls for honesty and one concrete, small physical start step.

Void adapts its length, pace, and task sizing around every line stored in your Living Memory (`user_manual_protected_lines` are locked read-only against AI edits).

---

## 5. User Data, API Keys & Third-Party Responsibility

- VoidCat ships **without** any bundled API key. Using online AI requires Bring Your Own Key (BYOK) for a provider you select (`Gemini`, `OpenAI-Compatible`, `Anthropic`, or a local `Ollama` / `LM Studio` endpoint).
- You are responsible for complying with the terms of service, billing limits, and local network/jurisdiction rules of whichever AI provider you connect.
- If you self-host VoidCat's Express proxy (`server.ts`), keep your own `GEMINI_API_KEY` private in `.env.local` and never commit keys to source control.
- The optional offline speech pack (`dkaraush/tinyasr`) is downloaded strictly on user action in Settings. It is decoupled from the core app code and retains its own upstream license (`GPL-3.0-or-later`, with `Silero VAD` under `MIT`).

---

## 6. No Ads, No Telemetry, No Mandatory Support

- VoidCat contains no ad networks, no behavioral analytics, no dark patterns, and no paid lockouts inside the app.
- The coffee link (`https://mbnd.ir/coffee`) lives quietly inside Settings > Appearance / Guide only. Void never asks for donations, never shows popups about it, and never gates any feature behind payment.

---

## 7. Open-Source License (`GNU AGPL-3.0-or-later`)

VoidCat is free and open-source software licensed under the **GNU Affero General Public License v3.0 or later** ([LICENSE](LICENSE)).

In plain language (this summary is for readability; the official GNU AGPL-3.0 text governs legally):

- **You may** read, run, modify, study, and share VoidCat freely for personal, educational, research, or commercial use.
- **You must** keep copyright and license notices intact and publish the **full corresponding source code** under the same `AGPL-3.0-or-later` license whenever you distribute modified copies **or** run a modified version as a network/web service for others.
- **Closed-source clones are forbidden.** Nobody can copy VoidCat, rebrand it, lock the changes behind a private server, and sell access without releasing their modified source code under AGPL-3.0.
- **No warranty:** VoidCat is provided "as is" without warranty of any kind.
- **Permissions beyond the license:** For separate commercial arrangements or questions, contact the maintainer via the GitHub repository: [github.com/mbndCoder/VoidCat](https://github.com/mbndCoder/VoidCat).
