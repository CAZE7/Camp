# Pinterest API v5 Write Scopes & Human-Approved Publishing Workflow

This runbook documents how workspace owners re-authorize `composio:PINTEREST` with Pinterest API v5 write scopes and safely create boards and publish pins for `12v-planer.de` (Business account `1126181587978405923`, `@elektroplanercamper`).

## 1. Required OAuth Scopes & Guardrails

### Required Pinterest API v5 Scopes

- **Read / analytics scopes (existing):**
  - `user_accounts:read`
  - `boards:read`
  - `pins:read`
- **Write scopes (to add on re-authorization):**
  - `boards:write`
  - `pins:write`

### Out-of-Scope / Forbidden

- **Never request** paid Pinterest Ads scopes (`ads:read`, `ads:write`).
- **No automated deletion:** `DELETE` endpoints for boards and pins are intentionally excluded from `lib/pinterest/` and `scripts/pinterest/publish.ts`.
- **No credentials in repo or shared memory:** OAuth tokens and client secrets must only exist in Composio's secret store or ephemeral runtime environment variables (`PINTEREST_ACCESS_TOKEN`).
- **No background writes:** Write actions are blocked whenever `CI`, `GITHUB_ACTIONS`, `AUTOMATED_LOOP`, or `BACKGROUND_RUN` is truthy.

Verify a granted scope list locally:

```bash
npm run pinterest:publish -- verify-scopes \
  --scopes user_accounts:read,boards:read,pins:read,boards:write,pins:write
```

## 2. Re-authorizing `composio:PINTEREST` & Standard Access Check

1. Open the workspace Composio dashboard for the `composio:PINTEREST` connection (Business account `1126181587978405923`).
2. Re-authorize the OAuth connection with the five required scopes above (`user_accounts:read`, `boards:read`, `pins:read`, `boards:write`, `pins:write`) — explicitly excluding `ads:write`.
3. **Check Pinterest API v5 access tier:**
   - Pinterest **Trial Access** apps can test write endpoints against the app owner's account, while **Standard Access** approval from Pinterest is required for production write access on public business accounts.
   - During re-authorization, confirm in the Pinterest Developer Portal whether the connected app has **Standard Access** (or verify a single approved test pin on account `1126181587978405923`).
4. **Verify the `composio:PINTEREST` tool catalog** lists all nine required tools (six existing read tools + three write tools):
   - Read: `GET_PROFILE`, `GET_ACCOUNT_ANALYTICS`, `LIST_BOARDS`, `LIST_PINS`, `GET_TOP_PINS`, `GET_PIN_ANALYTICS`
   - Write: `CREATE_BOARD`, `UPDATE_BOARD`, `CREATE_PIN`

You can validate the catalog tool list with:

```bash
npm run pinterest:publish -- verify-catalog \
  --tools GET_PROFILE,GET_ACCOUNT_ANALYTICS,LIST_BOARDS,LIST_PINS,GET_TOP_PINS,GET_PIN_ANALYTICS,CREATE_BOARD,UPDATE_BOARD,CREATE_PIN
```

## 3. Approval Workflow (Generate -> Dry-Run -> Human Review -> Publish)

Every publishing batch is a JSON file containing `boards` and `pins`. All destination URLs must target canonical `https://12v-planer.de` sitemap routes with `utm_source=pinterest&utm_medium=organic&utm_campaign=<board_slug>` (plus a valid `?template=<id>` only on `/planer/`), and all image URLs must reference vertical `1000×1500` assets under `https://12v-planer.de/pins/<filename>.png` listed in `lib/seo/pins.manifest.json`:

```json
{
  "boards": [
    {
      "name": "Fertige Camper-Schaltpläne & Beispiel-Setups",
      "description": "Praxisnahe Beispiel-Schaltpläne für den Camper-Selbstausbau: vom einfachen Wochenend-Bulli über den autarken Kastenwagen bis zum großen Winter-Autark-Setup mit Landstrom und Dokumentation.",
      "privacy": "PUBLIC"
    }
  ],
  "pins": [
    {
      "boardName": "Fertige Camper-Schaltpläne & Beispiel-Setups",
      "title": "Autark 24 V",
      "description": "Autark 24 V Camper-Schaltplan: 200 Ah LiFePO4 (25,6 V), 400 W Solar, 20 A Ladebooster, Landstrom und 1200 W Wechselrichter — kostenlos im 12V-Planer.",
      "destinationUrl": "https://12v-planer.de/beispiele/autark-24v/?utm_source=pinterest&utm_medium=organic&utm_campaign=beispiel-schaltplaene",
      "imageUrl": "https://12v-planer.de/pins/blueprint-autark-24v.png",
      "altText": "Schaltplan-Vorlage Autark 24 V: 200 Ah LiFePO4 (25,6 V), 400 W Solar, 20 A Ladebooster, Landstrom und 1200 W Wechselrichter"
    }
  ]
}
```

### Step 0: Generate the DACH Launch Batch

Generate (or refresh) the deterministic DACH launch batch from `lib/seo/pins.manifest.json` and `lib/pinterest/dachCatalog.ts`:

```bash
npm run pinterest:generate-batch
```

This writes `docs/marketing/pinterest-dach-launch-batch.json` with all 6 DACH boards and all 55 vertical `/pins/*.png` entries (use `--out <path>` for a custom output path or `--check` to verify the checked-in batch is up to date).

---

## 4. Zero-API Publishing: Bulk Create CSV & Per-Board RSS Auto-Publish

When Pinterest API v5 Standard Access write approval is pending (or when only read-only `composio:PINTEREST` tools are available), use the two built-in zero-API distribution paths below. Both emit the exact same validated 55 pins, 1000×1500 `/pins/*.png` assets, and UTM-tagged `https://12v-planer.de/...` destination URLs as the API batch.

### 4.1 Scheduled Launch via Pinterest Business Hub Bulk Create CSV (30-Day Waves)

Pinterest Business Hub Bulk Create Pins enforces a **30-day maximum scheduling horizon** (`MAX_BULK_CSV_SCHEDULE_DAYS = 30`) from the upload date and rejects rows scheduled more than 30 days ahead. Because the full paced DACH batch spans more than 30 days across `playbook`, `daily`, and `every-2-days` cadences, scheduled exports are automatically split into sequential **30-day CSV waves** (`<stem>-wave-<N>.csv`) that preserve global cadence and round-robin board ordering across wave boundaries.

1. **Generate (or verify) the deterministic Bulk Create CSV waves** from `lib/seo/pins.manifest.json` and `lib/pinterest/dachCatalog.ts`:

   ```bash
   # Generate or refresh docs/marketing/pinterest-dach-launch-batch.csv (unscheduled, deterministic for CI)
   npm run pinterest:generate-batch -- --csv

   # Generate 30-day paced launch waves distributed round-robin across all 6 boards
   # (matches docs/marketing/pinterest-dach-playbook.md: ~1 pin/day in weeks 1-2, then 4 pins/week)
   # Writes /tmp/pinterest-dach-scheduled-wave-1.csv, -wave-2.csv, -wave-3.csv
   npm run pinterest:generate-batch -- --csv --start-date 2026-05-01 --out /tmp/pinterest-dach-scheduled.csv

   # Print a single wave to stdout (required when using --stdout on a multi-wave schedule)
   npm run pinterest:generate-batch -- --csv --start-date 2026-05-01 --cadence daily --wave 1 --stdout

   # Verify byte-identical parity of the checked-in unscheduled CSV (CI / pre-upload drift check)
   npm run pinterest:generate-batch -- --csv --check
   ```

   Optional flags: `--out <path>` writes to a custom location (multi-wave scheduled runs emit `<stem>-wave-<N>.csv` and log each wave's date range and pin count), `--wave <N>` selects a single wave (required when combining `--stdout` with a multi-wave schedule), `--stdout` prints the RFC 4180 CSV to standard output, `--start-date <YYYY-MM-DD>` enables paced round-robin `Publish date` scheduling (`YYYY-MM-DDT09:00:00` UTC), and `--cadence <playbook|daily|every-2-days>` selects the scheduling rhythm.

2. **Confirm the CSV columns & validation**:
   - Each generated wave file uses the Pinterest Business Hub Bulk Create Pins header (`Title,Media URL,Pinterest board,Thumbnail,Description,Link,Publish date,Keywords`) covering all 55 pins across the 6 German DACH boards (the unscheduled CSV is emitted with 55 validated rows in one file), with every scheduled row's `Publish date` guaranteed to fall within **30 days** of that wave's own start date (`MAX_BULK_CSV_SCHEDULE_DAYS = 30`).
   - `Keywords` is deterministically populated on all 55 rows with 100% German (`de-DE`) keywords derived from each board definition and pin metadata.
   - `Description` is strictly validated against Pinterest Bulk Create CSV's **500-character** limit (`MAX_BULK_CSV_DESCRIPTION_LENGTH = 500`), while Pinterest API v5 JSON payloads retain `MAX_PIN_DESCRIPTION_LENGTH = 800`.
   - `Thumbnail` is intentionally blank for static PNG pins. `Publish date` is populated when `--start-date <YYYY-MM-DD>` is supplied and blank in the checked-in CI artifact so `--csv --check` stays deterministic without wall-clock timestamps.
3. **Create the 6 German boards in Pinterest Business Hub** (if not already present) using the exact board names from `lib/pinterest/dachCatalog.ts` / `docs/marketing/pinterest-dach-launch-batch.json`.
4. **Upload wave-by-wave in Pinterest Business Hub**:
   - Sign in to the Business account (`1126181587978405923`, `@elektroplanercamper`) and open **Business Hub -> Create -> Bulk create Pins** (or **Create Pin -> Create multiple Pins via CSV**).
   - **Wave 1:** Upload `<stem>-wave-1.csv` on (or on the day before) Wave 1's logged `startDate` so all rows in the wave fall within Pinterest's 30-day scheduling window.
   - **Subsequent waves (`wave-2`, `wave-3`, ...):** Upload each next wave on its logged `startDate` (once the final `Publish date` of that wave is <= 30 days ahead). For immediate unscheduled publishing of all 55 pins, upload `docs/marketing/pinterest-dach-launch-batch.csv`.
   - Confirm Pinterest maps all 55 rows across the waves to their target boards with titles, descriptions (<= 500 chars), German `Keywords`, `1000×1500` PNG media URLs, UTM-tagged destination links (`utm_source=pinterest&utm_medium=organic&utm_campaign=<board_slug>`), and paced `Publish date` values, then submit each wave.

### 4.2 Ongoing Automation via Per-Board Pinterest RSS Auto-Publish (`/pins/rss/<board-slug>.xml`)

1. **How the per-board RSS feeds are built and verified**:
   - `npm run build` runs `scripts/seo/generateLlms.ts`, which reads the exact positive byte sizes of all 55 PNG files in `public/pins/*.png` and writes 6 board-scoped RSS 2.0 feeds under `public/pins/rss/<board-slug>.xml` (copied into `out/pins/rss/<board-slug>.xml`) via `generateBoardPinsRssFeeds()` from `lib/seo/rss.ts`, alongside the optional aggregate feed `public/pins/rss.xml`.
   - Each `<item>` contains `<title>`, XML-escaped UTM-tagged `<link>`, deterministic `<guid isPermaLink="false">`, `<description>`, board `<category>`, deterministic `<pubDate>` derived from `normalizeContentRevision`, `<enclosure url="..." length="<exact-png-bytes>" type="image/png" />`, and `<media:content medium="image" type="image/png" width="1000" height="1500" />`.
   - `lib/seo/robotsPolicy.ts` explicitly allows all 6 `/pins/rss/<board-slug>.xml` feeds and `/pins/rss.xml`, and `scripts/seo/auditExport.ts` fails the build if any feed is missing, drifts from the generator, or contains zero-byte/mismatched `<enclosure>` lengths.
   - The canonical blog/guide feed at `/rss.xml` remains unchanged for existing RSS subscribers.
2. **Configure 6 per-board RSS Auto-Publish feeds in Pinterest**:
   - Confirm `12v-planer.de` is claimed under **Settings -> Claimed external accounts** in Pinterest Business Hub.
   - Pinterest RSS Auto-Publish maps **one RSS feed URL to one target board** and ignores `<category>` for board routing. Open **Settings -> Bulk create Pins / Auto-publish from RSS** and register each of the 6 board-scoped feed URLs to its matching German board:
     - `https://12v-planer.de/pins/rss/schaltplan-vorlagen.xml` -> **12V Schaltplan Vorlagen für Camper & Kastenwagen** (9 pins)
     - `https://12v-planer.de/pins/rss/kabel-sicherungen-rechner.xml` -> **12V Kabelquerschnitt, Spannungsfall & Sicherungen** (7 pins)
     - `https://12v-planer.de/pins/rss/batterie-solar-autarkie.xml` -> **Camper Batterie (LiFePO4/AGM), Solar & Laden** (20 pins)
     - `https://12v-planer.de/pins/rss/beispiel-schaltplaene.xml` -> **Fertige Camper-Schaltpläne & Beispiel-Setups** (10 pins)
     - `https://12v-planer.de/pins/rss/dach-heizung-rechner.xml` -> **Camper Dachplanung & Standheizung berechnen** (4 pins)
     - `https://12v-planer.de/pins/rss/camper-selbstausbau-guides.xml` -> **Camper Selbstausbau: Fahrplan, Holzbau & Zulassung** (5 pins)
   - Do **not** connect the optional aggregate feed (`https://12v-planer.de/pins/rss.xml`) for multi-board auto-publishing, as Pinterest would route all 55 pins into a single board.
   - Save all 6 feed connections. Pinterest polls each board feed automatically after each static site deployment and creates new pins directly on the assigned board whenever new entries are added to `lib/seo/pins.manifest.json`.

---

### Step 1: Dry-Run (Zero Writes)

Run the dry-run planner first. It queries `LIST_BOARDS` and `LIST_PINS`, validates every destination URL against canonical `12v-planer.de` routes in `lib/site.ts` and `lib/seo/inventory.ts` (`SITEMAP_ROUTES`), enforces UTM tags, `?template=` allowlists, and manifest-backed `/pins/*.png` assets, reuses existing boards by normalized name, skips already-published pins (normalizing out `utm_*` query parameters), splits pins at `--max-pins`, and prints a deterministic `planDigest` without performing any writes:

```bash
PINTEREST_ACCESS_TOKEN="<runtime-token>" \
  npm run pinterest:publish -- dry-run --batch docs/marketing/pinterest-dach-launch-batch.json --max-pins 5 --pace-ms 5000
```

For local payload validation without a token, pass `--offline` (and optionally `--snapshot existing.json`):

```bash
npm run pinterest:publish -- dry-run --batch docs/marketing/pinterest-dach-launch-batch.json --offline
```

### Step 2: Explicit Human Approval & Paced Publish

After inspecting the dry-run JSON output (proposed boards, canonical destination URLs, skipped duplicates, and deferred drafts), copy `plan.planDigest` and execute with explicit `--approve` and `--approved-by`:

```bash
PINTEREST_ACCESS_TOKEN="<runtime-token>" \
  npm run pinterest:publish -- publish \
  --batch docs/marketing/pinterest-dach-launch-batch.json \
  --approve "<planDigest-from-dry-run>" \
  --approved-by "<your-name>" \
  --max-pins 5 \
  --pace-ms 5000 \
  --log /tmp/pinterest-publish-log.jsonl
```

- If the batch contains more eligible pins than `--max-pins`, publishing stops cleanly with exit code `0`, `stoppedByCap: true`, and lists all remaining drafts in `deferredPins`.
- If a transient Pinterest API error interrupts a run, re-running `dry-run` -> `publish` checks `LIST_BOARDS` and `LIST_PINS` first, reuses already-created boards, skips already-published pins, and publishes only the remaining approved items.

### Step 3: Post-Publish Verification & Analytics Tracking

1. If you published via `npm run pinterest:publish`, inspect the appended JSONL log (`/tmp/pinterest-publish-log.jsonl`) containing `runId`, `timestamp`, `boardId`, `pinId`, `destinationUrl`, `approvedBy`, and `planDigest`.
2. Confirm published boards and pins via read-only `composio:PINTEREST` tools (`LIST_BOARDS`, `LIST_PINS`) on Business account `1126181587978405923`.
3. Generate a DACH traction report (Day 30, 60, or 90 gate) using `npm run pinterest:report` (read-only `user_accounts:read`, `boards:read`, and `pins:read` scopes). By default, live mode discovers all `12v-planer.de` pins via `LIST_BOARDS` and `LIST_PINS` — so pins published through **Bulk Create CSV** or **Per-Board RSS Auto-Publish** are tracked automatically without a local publish log:

```bash
# Zero-log live report (discovers CSV, RSS, and API pins automatically)
PINTEREST_ACCESS_TOKEN="<runtime-token>" \
  npm run pinterest:report -- \
  --start-date 2026-11-01 \
  --end-date 2026-11-30 \
  --checkpoint 90 \
  --format markdown
```

- Pass `--log /tmp/pinterest-publish-log.jsonl` to merge local API publish-log metadata with live discovery (deduplicated by `pinId`, keeping `--log` metadata on overlaps).
- Pass `--skip-discovery` together with `--log <file>` to skip `LIST_BOARDS` / `LIST_PINS` and restrict reporting strictly to entries in `--log`:

```bash
PINTEREST_ACCESS_TOKEN="<runtime-token>" \
  npm run pinterest:report -- \
  --log /tmp/pinterest-publish-log.jsonl \
  --skip-discovery \
  --start-date 2026-11-01 \
  --end-date 2026-11-30 \
  --checkpoint 90 \
  --format markdown
```

- Pass `--format json` for machine-readable output or `--out <path>` to write the report to disk.
- To test rollups and Day 30 / 60 / 90 gate transitions offline without a live token (zero network calls), pass `--offline` and `--snapshot <file>` (snapshots may include optional `boards` and `discoveredPins` arrays for zero-log offline discovery, and/or `--log <file>`):

```bash
npm run pinterest:report -- \
  --offline \
  --snapshot /tmp/pinterest-analytics-snapshot.json \
  --checkpoint 90 \
  --format markdown
```
