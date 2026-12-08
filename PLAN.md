# Adelana Art Museum — Project Plan

## Project Context

**Adelana** is a contemporary fine-art brand presented as an immersive, single-page "digital museum" experience. The goal is the pacing and restraint of a real gallery visit: cinematic entrance, curated exhibition flow, studio process storytelling, and a private collector concierge — not a typical marketing landing page.

- **Brand voice:** quiet, sophisticated, timeless. No hype, no exclamation marks, no emojis. The work speaks for itself.
- **Audience:** private collectors, art advisors, interior designers.
- **Live URL reference:** `ADELANA.ART` (see footer in `src/App.tsx`).

## Current State (Phase: pre-launch hardening)

Working single-page app, git history complete, deployable. Nothing is broken; what remains is launch-blocking detail work and cleanup.

**As of 2026-12-07:** the production bundle was verified to boot and serve correctly (see Open Task 0). The app has never been deployed — the build compiled and the server ran, but `npm start` crashed on load until this session. Remaining work splits into two buckets: items that need the artist or the studio (artwork data, Formspree inbox), and items that can be done in code (deployment target, accessibility, OG tags).

### Stack
React 19 · TypeScript · Vite 6 · Tailwind v4 (`@tailwindcss/vite`) · `motion` (Framer Motion successor) · `lucide-react` · Express 4 · `@google/genai`

### Architecture
- `server.ts` — Express host on port 3000. Mounts the concierge API route, then either Vite in middleware mode (dev) or static `dist/` with SPA fallback (prod). Single origin, so no CORS/proxy config needed.
- `api/collector/chat.ts` — Gemini-backed concierge endpoint. System instruction encodes the brand voice and the 8-step fabrication process; falls back from `gemini-3.5-flash` → `gemini-3-flash` on 503 overload with a 1.5s backoff.
- `src/App.tsx` — owns `activeSection` + `selectedArtworkId` state and renders one section at a time with `AnimatePresence`. No router by design (deliberate: transitions are curated, not URL-driven).
- `src/data.ts` — the collection: 6 artworks + 9 atelier phases. Single source of truth for both UI and the AI context.

### Section Map
| Section | Component | Purpose |
|---|---|---|
| entrance | `MainEntrance.tsx` | Cinematic hero, featured work, entry into gallery |
| gallery | `MainGallery.tsx` | Artwork list + detail (story, meaning, macro texture) |
| wall-view | `WallView.tsx` | Virtual hung wall using `wallScale` for relative sizing |
| process | `ProcessAtelier.tsx` | The 9-phase studio process |
| concierge | `Concierge.tsx` | Gemini chat **and** the inquiry form (Formspree) |
| ambient audio | `Header.tsx` + `utils/ambient-tone.ts` | `room-tone.wav`, WebAudio-generated reactive tone |

### Env
- `GEMINI_API_KEY` — required, server-side only. Never expose to the client.
- `APP_URL` — used for self-referential links on deploy.

---

## Open Tasks

### 0. Production server crashes on startup — **RESOLVED 2026-12-07**
`npm run build` bundles `server.ts` to CommonJS (`--format=cjs`), but `server.ts` derived `__filename` from `import.meta.url`. esbuild replaces `import.meta` with `{}` in CJS output, so `fileURLToPath(undefined)` threw `TypeError [ERR_INVALID_ARG_TYPE]` at module load. `npm start` → `node dist/server.cjs` died immediately; the app had never actually booted in production mode.
- [x] Remove the dead `express.static("src/assets/images")` mount — the directory did not exist; images live in `public/images` and are already served from `dist/`
- [x] Delete the now-unused `__filename` / `__dirname` / `fileURLToPath` block — this alone fixed the crash, since `__dirname` was only ever used by the dead mount
- [x] Documented *why* `process.cwd()` is used instead (`import.meta.url` is ESM-only, `__dirname` is CJS-only, and this file runs as ESM under `tsx` and as CJS in the bundle) in a comment block in `server.ts`
- [x] Verified: `npm run build` now emits no `import.meta` warning; `NODE_ENV=production npm start` reaches "listening on"; `/healthz` → 200 JSON; `/` → 200 HTML; `/images/i-am.png` → 200; `/audio/room-tone.wav` → 200; SPA fallback → 200 on deep links; `POST /api/collector/chat` → 400 with `{"error":"Message is required."}` (validation intact); `npm run dev` still boots and serves
- [x] `npm run lint` (`tsc --noEmit`) still exits 0
- [ ] Optional nit: a `GET /api/collector/chat` currently falls through to the SPA catch-all and returns `index.html` with HTTP 200 instead of a 404/405 JSON response. Harmless for the client (it always POSTs), but confusing when debugging. Guard the catch-all with an `/api` prefix check if this ever bites.

### 1. Replace placeholder artwork data — **blocking**
`src/data.ts` carries an explicit ⚠️ warning: all six pieces have `dimensions: "Dimensions TBD"` and generic `materials: "Mixed media on canvas."` Stories/meanings are drafted in brand voice and are launch-acceptable; dimensions and materials are **not** and must come from the artist.
- [ ] Get real dimensions + materials for: I AM, Mother and Child, Among Us, Wonderful Nina, CrossRoads, Eyes and Thoughts
- [ ] Apply to `src/data.ts`, then delete the ⚠️ comment block
- [ ] Confirm `seriesSize` / `status` per piece (edition of 5? unique original?)

### 2. Inquiry form — verify before launch
`Concierge.tsx:130` POSTs to a hardcoded Formspree endpoint (`formspree.io/f/mojgeblr`), added in commit `0573064`. Needs:
- [ ] Confirm the form ID is live and delivers to the intended inbox
- [ ] Move the endpoint to an env var if more than one environment (prod/staging) will exist
- [ ] Confirm spam protection (Formspree honeypot/recaptcha) is enabled
- [ ] Verify required fields match what the studio actually needs

### 3. Deployment config
- [ ] Confirm target (Cloud Run per `metadata.json` / AI Studio, or elsewhere)
- [ ] Set `NODE_ENV=production` so the static-serve path in `server.ts` is used
- [x] Add a `PORT` env fallback — was hardcoded to `3000`, which Cloud Run assigns dynamically. Now `const PORT = Number(process.env.PORT) || 3000;` (verified by booting on `PORT=3101`)
- [x] Health check route — `GET /healthz` → `{"status":"ok"}`, registered **before** the SPA fallback `app.get("*")` so the catch-all cannot swallow it (verified in both dev and prod)
- [x] Deployment blocker cleared — the production bundle now boots, so the target platform can actually be reached

### 4. Cleanup / correctness
- [x] `server.ts:25` mounts `express.static("src/assets/images")` — **this directory does not exist.** Images actually live in `public/images`. Remove the dead mount (or move the images). → tracked under Open Task 0
- [x] Confirm `public/.DS_Store` and `assets/.aistudio/` are gitignored — `public/.DS_Store` is covered by the root `.gitignore`; `assets/.aistudio/` self-ignores via its own `.gitignore`. Neither is tracked.
- [x] Run `npm run lint` (currently `tsc --noEmit`) — passes clean (exit 0) as of 2026-12-07, including the `any` types in `chat.ts` and the `req as any` casts in `server.ts`
- [x] Check `MacroPrompt` usage — **dead data.** Defined on `Artwork` in `src/types.ts` and populated with the same placeholder string in all six entries in `src/data.ts`, but never read by any component and never sent to Gemini (`Concierge.tsx:84-91` whitelists the fields it forwards). Remove the field, or give it a real consumer.
- [ ] `index.html` meta description + OG tags for link sharing — description and favicon links are already in place; `og:` / `twitter:` tags are still missing
- [x] Favicons exist (192/512/apple-touch) — verified `index.html` references all four (`favicon.ico`, `favicon-192.png`, `favicon-512.png`, `apple-touch-icon.png`)
- [ ] Commit `PLAN.md` — it is currently untracked (`git status` shows `?? PLAN.md`) and is the only copy of this project context

### 5. Polish / accessibility
Verified 2026-12-07: the app has **zero `aria-*` attributes, zero `role`, zero `tabIndex`, and zero `focus-visible:` styles** across all seven components. The only keyboard handler in the codebase is `Enter`-to-send in the chat input (`Concierge.tsx:283`). The rest is mouse/touch-only.

- [ ] Add `aria-label` to the icon-only buttons — `audio-toggle-btn` (`Header.tsx:97`, has `title` only) and `mobile-menu-toggle` (`Header.tsx:136`, has neither `title` nor `aria-label`)
- [ ] Add `aria-current="page"` / `aria-current="true"` to the active section button in both the desktop nav and the mobile drawer
- [ ] Replace `focus:outline-none` with `focus-visible:` ring styles — it is currently applied to the chat input (`Concierge.tsx:285`) and the volume slider (`Header.tsx:129`), which strips the focus ring outright
- [ ] Make the branding logo keyboard-reachable — it is a `<div onClick>` (`Header.tsx:54`), so it is invisible to keyboard and screen-reader users
- [ ] Keyboard navigation through the gallery and the virtual wall — artwork selection in `MainGallery.tsx` and `WallView.tsx` is currently pointer-only
- [ ] Screen-reader labels on the artwork images (`InteractiveArtworkImage.tsx` uses `alt={title}`, which is a start but does not describe the piece)
- [ ] `prefers-reduced-motion` respected for the 1.1s section transitions in `App.tsx` — not implemented anywhere. `motion`'s `MotionConfig reducedMotion="user"` is the smallest correct fix
- [ ] Mobile pass on the virtual wall (`WallView.tsx` — absolute positioning is the risk area)
- [x] Ambient audio must not autoplay audibly — confirmed safe: `ambientSoundscape.start()` is only ever called from the `audio-toggle-btn` click handler (`Header.tsx:24-33`), never on mount, and it fades from volume 0

#### Minor audio polish (optional)
- [ ] `Header.tsx:29-30` calls `start()` before `setVolume()`, so the tone fades up to the default `0.35` and then drops to `0.2` — swap the two calls to avoid the audible spike
- [ ] `ambient-tone.ts:8` — `start()` returns early while `isPlaying` is still `true`, so a fast off/on toggle during the 1.4s fade never resumes audio (`stop()` only clears the flag in its fade callback)

---

## Done

- [x] Initial web design — entrance, gallery, process, concierge sections
- [x] Language/brand voice pass across all copy
- [x] Creative process section (9 atelier phases)
- [x] Ambient audio fixed
- [x] Favicons + meta description
- [x] Gemini chat API working (`gemini-3.5-flash` with fallback)
- [x] Formspree inquiry form wired
- [x] Artwork descriptions drafted
- [x] TypeScript clean — `npm run lint` (`tsc --noEmit`) exits 0 (verified 2026-12-07)
- [x] Production build compiles — `vite build` emits `dist/` with all images, audio, and favicons copied from `public/` (verified 2026-12-07)
- [x] `public/.DS_Store` and `assets/.aistudio/` confirmed gitignored (verified 2026-12-07)
- [x] `macroPrompt` confirmed dead data — never rendered, never sent to Gemini (verified 2026-12-07)
- [x] **Production server boots** — removed the `import.meta.url` / `__dirname` block and the dead `src/assets/images` static mount from `server.ts`; the CJS bundle no longer throws `ERR_INVALID_ARG_TYPE` on load (2026-12-07)
- [x] `PORT` env fallback + `GET /healthz` health check added to `server.ts` (2026-12-07)