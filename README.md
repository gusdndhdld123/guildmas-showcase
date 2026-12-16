# Factory #Guildmas Showcase — Gingerbread Village & Santa's Factory 4/4

Everything I built with **Factory Droid** and **Workstreams** during the 12 Days of `#Guildmas` (5/5 `D·R·O·I·D` stamps + 4/4 Finale tied #1).

- **Playable Gingerbread Village (Live):** https://gusdndhdld123.github.io/guildmas-showcase/
- **Boarding Pass:** 5/5 `D·R·O·I·D` stamps completed
- **Santa's Factory Finale:** 4/4 departments lit, tied #1 (`396/396` tests passing, untouched original tests)

<p align="center">
  <img src="assets/gingerbread-hero.png" alt="Gingerbread Village" width="48%" />
  <img src="assets/boarding-pass.png" alt="Guildmas Boarding Pass 5/5" width="48%" />
</p>

---

## 1. Interactive Gingerbread Village (`index.html`)

Built for **Stop O** using **3 parallel Factory Workstream agents** (village illustration, Canvas Candy Catch mini-game, and bilingual English/Korean architecture cards) plus a review agent verifying desktop (`1440px`) and mobile (`360px`) layouts.

- **Single self-contained HTML file** — zero dependencies, zero external network requests, runs offline from `file://` or directly on GitHub Pages.
- **6 cookie houses** mapping to core Supabase building blocks:
  1. `01 Auth Cottage` — invited member sign-in and session identity
  2. `02 RLS Gatehouse` — row-level security isolation per tenant/role
  3. `03 Realtime Bakery` — live event delivery for team messaging
  4. `04 Storage Pantry` — attachment and file storage
  5. `05 Edge Workshop` — lightweight server-side hooks and installers
  6. `06 Postgres Town Hall` — core organization and membership schema
- **Candy Catch mini-game + snowfall** — HTML5 Canvas falling snow with roof accumulation, keyboard/touch basket controls, and reduced-motion accessibility mode.

Open it live: **[gusdndhdld123.github.io/guildmas-showcase](https://gusdndhdld123.github.io/guildmas-showcase/)**

---

## 2. Santa's Factory Finale — 4/4 Tied #1 (`finale/`)

Fixed all four broken North Pole departments in parallel using **4 specialist Droid CLI workers (`droid exec`)** coordinated by a dispatcher, with zero edits to any `test/` file and a post-fix self-review pass before pushing.

| Department | Specialist Droid | Tests | Highlights |
| --- | --- | --- | --- |
| `wrapping` | **The Wrapper** | 100 / 100 | Grapheme-cluster emoji wrapping, CRLF + quoted multi-line manifest line tracking |
| `night-shift` | **The Night Owl** | 98 / 98 | Host-independent UTC weekday handling, O(N log N) sweep-line overlap finder for 300k shifts |
| `village` | **The Foreman** | 100 / 100 | Spec-order topological sort, clean loop-only cycle extraction |
| `naughty-list` | **The Closer** | 98 / 98 | Order-independent union-find name clustering, fractional-second & signed UTC offset parsing |

Read the full radio-tower log written by the crew: **[`finale/CREW_LOG.md`](finale/CREW_LOG.md)**

### Run the Finale test suite locally

Requires Node.js 20+ (no install needed):

```bash
cd finale
npm test
```

Expected output:

```text
  LIT   Wrapping      (The Wrapper)
  LIT   Night Shift   (The Night Owl)
  LIT   Village       (The Foreman)
  LIT   Naughty List  (The Closer)

  4/4 departments lit. Christmas, shipped.
```

---

## Security & Privacy Note

No personal credentials, player codes, voucher codes, or private application source code are included in this repository.
