# VoidCat: Privacy Policy & Local-First Data Architecture

English | [🇮🇷 نسخه فارسی](PRIVACY.fa.md) | [← Back to README](README.md)

## 1. Zero Central Servers, Zero Accounts, Zero Telemetry

VoidCat runs with no central user database, no signup wall, no behavioral analytics, no crash-reporting phone-home service, and no advertising SDKs. Your tasks, projects, core goals, timer history, autopsy notes, Survival Sky stars, and living memory live exclusively on your device inside `IndexedDB` (via `Dexie.js`) and `localStorage`.

Even the React Error Boundary (`AppErrorBoundary` in `src/App.tsx`) keeps errors strictly local instead of sending logs anywhere.

---

## 2. Exact Data Egress (What Leaves Your Device)

Nothing leaves your device unless you actively turn on a feature that requires a network call:

| Feature | What Leaves Your Device | Destination |
|---|---|---|
| **Offline / Manual Mode** | Nothing | Local device only |
| **Optional `tinyasr` Offline Speech Pack** | One-time model download request when you press Download in Settings; zero audio ever uploaded afterward (stored locally via CacheStorage with IndexedDB fallback) | Upstream model host fetched once; no online speech API is called by VoidCat |
| **Built-In Cloudflare Demo AI (`/api/demo/dispatch`)** | Used automatically when you have no personal API key or custom URL (unless you switch to Offline / Manual Mode): sends the same prompt context to the Worker; for strict daily quota enforcement (`8/day` per user, `150/day` global), stores a daily **salted SHA-256 hash** of your IP + UTC date and a signed `HttpOnly` cookie (`vc_did`) inside Cloudflare's SQLite Durable Object (`DEMO_QUOTA_DO`, optional `DEMO_QUOTA_KV` fallback) — never raw IPs, never conversation logs | Hosted Cloudflare Worker (`voidcat.mbnd-coder.workers.dev` / `voidcat.mbnd.ir`), routed to whichever demo backend the host configured (`Cloudflare Workers AI`, `Gemini`, `OpenAI-compatible`, or `Anthropic`) |
| **Online AI (BYOK)** | Current prompt context (`living_core_memory`, active task/queue summary, recent chat turns, clock/timezone, and your message) | Exclusively the `Base URL` and model you configured in Settings (Google Gemini, OpenAI-Compatible endpoint, Anthropic, or local `Ollama` / `LM Studio`) |
| **Local Express Proxy (`server.ts`)** | Same AI payload routed only to prevent browser CORS blocks on custom endpoints | Public HTTPS destinations validated against SSRF rules (or loopback only if self-hosted intentionally) |
| **Optional Links (GitHub / Coffee)** | Standard link navigation only when you click them | `github.com/mbndCoder/VoidCat` / `mbnd.ir/coffee` |

---

## 3. Proxy Security & Secret Protection (`server.ts`)

When running VoidCat through its Express proxy:

- **SSRF protection:** `isPrivateOrReservedIp` and `assertPublicHttpsDestination` block private LAN ranges, link-local metadata endpoints (`169.254.169.254`), embedded URL credentials, and DNS-alias wildcards (`.nip.io`, `.sslip.io`, `.xip.io`), while safely allowing DNS-resolved TUN fake-IP routing (`198.18.0.0/15` only for public hostnames).
- **Header & content hardening:** CRLF header injection is rejected; `/api` sets `X-Frame-Options: DENY` and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`; `/api/ai/proxy` forces non-HTML/SVG response content types.
- **Secret redaction:** `redactSecretsFromText` strips API keys and bearer tokens from upstream error messages before returning them to the client.
- **No blind retries:** Client `4xx`, redirect, and size-cap errors are never retried.

---

## 4. Honest Browser Storage & Security Limits

- VoidCat calls `navigator.storage.persist()` automatically, yet mobile browsers (notably **iOS / macOS Safari** when not installed to the Home Screen) can still evict `IndexedDB` and CacheStorage after ~7 days of inactivity or manual cache wipes. Installing VoidCat as a PWA and exporting periodic JSON backups is recommended (non-standalone Safari users also see a calm reminder inside **Settings > Memory & Data**).
- JSON backup exports **strip `apiKey` and `passcodeHash` by default**. Include them only if you explicitly opt in while moving backups between your own trusted devices.
- The built-in Privacy Lock deters casual access on a shared device. It is **not** full-disk encryption; protect sensitive devices with an OS passcode and disk encryption.
- Local API keys stored in browser storage are readable by anyone with full physical/OS access or browser DevTools access to your profile. Use a scoped or spending-limited API key whenever possible.

---

## 5. Deleting Your Data

You control deletion completely from **Settings > Memory & Data**:

- Edit or delete individual living-memory lines (manual lines stay protected from AI overwrites until you remove them).
- Wipe all AI memory with a single confirmation.
- Export a backup JSON at any time.
- Clear site/app storage or perform a full reset in Settings to erase all local records immediately.

---

## 6. Clinical Disclaimer & License

- VoidCat is not a doctor, therapist, or emergency service. See [RULES.md](RULES.md) for full safety and crisis resources.
- Licensed under **GNU AGPL-3.0-or-later** ([LICENSE](LICENSE)).
