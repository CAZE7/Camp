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
      "name": "12V Schaltplan Vorlagen für Camper & Kastenwagen",
      "description": "Kostenlose 12V-, 24V- und 48V-Schaltplan-Vorlagen für Kastenwagen, Sprinter, Ducato und Bulli. Direkt im Browser öffnen, anpassen und Querschnitte prüfen — ohne Anmeldung auf 12v-planer.de.",
      "privacy": "PUBLIC"
    }
  ],
  "pins": [
    {
      "boardName": "12V Schaltplan Vorlagen für Camper & Kastenwagen",
      "title": "Autark 24 V",
      "description": "Autark 24 V Camper-Schaltplan: 200 Ah LiFePO4 (25,6 V), 400 W Solar, 20 A Ladebooster, Landstrom und 1200 W Wechselrichter — kostenlos im 12V-Planer.",
      "destinationUrl": "https://12v-planer.de/planer/?template=autark-24v&utm_source=pinterest&utm_medium=organic&utm_campaign=schaltplan-vorlagen",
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

This writes `docs/marketing/pinterest-dach-launch-batch.json` with all 6 DACH boards and all 30 vertical `/pins/*.png` entries (use `--out <path>` for a custom output path or `--check` to verify the checked-in batch is up to date).

---

## 4. Zero-API Publishing: Bulk Create CSV & RSS Auto-Publish

When Pinterest API v5 Standard Access write approval is pending (or when only read-only `composio:PINTEREST` tools are available), use the two built-in zero-API distribution paths below. Both emit the exact same validated 30 pins, 1000×1500 `/pins/*.png` assets, and UTM-tagged `https://12v-planer.de/...` destination URLs as the API batch.

### 4.1 Immediate Launch via Pinterest Business Hub Bulk Create CSV

1. **Generate (or verify) the deterministic Bulk Create CSV** from `lib/seo/pins.manifest.json` and `lib/pinterest/dachCatalog.ts`:

   ```bash
   # Generate or refresh docs/marketing/pinterest-dach-launch-batch.csv
   npm run pinterest:generate-batch -- --csv

   # Verify byte-identical parity (CI / pre-upload drift check)
   npm run pinterest:generate-batch -- --csv --check
   ```

   Optional flags: `--out <path>` writes to a custom location and `--stdout` prints the RFC 4180 CSV to standard output.

2. **Confirm the CSV columns**: The generated file uses the Pinterest Business Hub Bulk Create Pins header (`Title,Media URL,Pinterest board,Thumbnail,Description,Link,Publish date,Keywords`) with 30 validated rows across the 6 German DACH boards. `Thumbnail`, `Publish date`, and `Keywords` are intentionally left blank for static PNG immediate publishing.
3. **Create the 6 German boards in Pinterest Business Hub** (if not already present) using the exact board names from `lib/pinterest/dachCatalog.ts` / `docs/marketing/pinterest-dach-launch-batch.json`.
4. **Upload in Pinterest Business Hub**:
   - Sign in to the Business account (`1126181587978405923`, `@elektroplanercamper`) and open **Business Hub -> Create -> Bulk create Pins** (or **Create Pin -> Create multiple Pins via CSV**).
   - Upload `docs/marketing/pinterest-dach-launch-batch.csv`.
   - Confirm Pinterest maps all 30 rows to their target boards with titles, descriptions, `1000×1500` PNG media URLs, and UTM-tagged destination links (`utm_source=pinterest&utm_medium=organic&utm_campaign=<board_slug>`).
   - Submit the batch to publish all 30 pins immediately.

### 4.2 Ongoing Automation via Pinterest RSS Auto-Publish (`/pins/rss.xml`)

1. **How `/pins/rss.xml` is built and verified**:
   - `npm run build` runs `scripts/seo/generateLlms.ts`, which writes `public/pins/rss.xml` (copied into `out/pins/rss.xml`) using `generatePinsRssXml()` from `lib/seo/rss.ts`.
   - Each `<item>` contains `<title>`, XML-escaped UTM-tagged `<link>`, deterministic `<guid isPermaLink="false">`, `<description>`, board `<category>`, deterministic `<pubDate>` derived from `normalizeContentRevision`, `<enclosure type="image/png" />`, and `<media:content medium="image" type="image/png" width="1000" height="1500" />`.
   - `lib/seo/robotsPolicy.ts` explicitly allows `/pins/rss.xml`, and `scripts/seo/auditExport.ts` fails the build if `out/pins/rss.xml` is missing or drifts from `generatePinsRssXml(SITE_BASE_PATH)`.
   - The canonical blog/guide feed at `/rss.xml` remains unchanged for existing RSS subscribers.
2. **Configure RSS Auto-Publish in Pinterest**:
   - Confirm `12v-planer.de` is claimed under **Settings -> Claimed external accounts** in Pinterest Business Hub.
   - Open **Settings -> Bulk create Pins / Auto-publish from RSS** and add the feed URL:
     - `https://12v-planer.de/pins/rss.xml`
   - Select the default fallback board (individual items already include their board name in `<category>`).
   - Save the feed connection. Pinterest polls `/pins/rss.xml` automatically after each static site deployment and creates new pins whenever new entries are added to `lib/seo/pins.manifest.json`.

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

1. Inspect the appended JSONL log (`/tmp/pinterest-publish-log.jsonl`) containing `runId`, `timestamp`, `boardId`, `pinId`, `destinationUrl`, `approvedBy`, and `planDigest`.
2. Confirm published boards and pins via read-only `composio:PINTEREST` tools (`LIST_BOARDS`, `LIST_PINS`) on Business account `1126181587978405923`.
3. Generate a DACH traction report (Day 30, 60, or 90 gate) directly from the JSONL publish log using `npm run pinterest:report` (read-only `user_accounts:read` and `pins:read` scopes):

```bash
PINTEREST_ACCESS_TOKEN="<runtime-token>" \
  npm run pinterest:report -- \
  --log /tmp/pinterest-publish-log.jsonl \
  --start-date 2026-11-01 \
  --end-date 2026-11-30 \
  --checkpoint 90 \
  --format markdown
```

- Pass `--format json` for machine-readable output or `--out <path>` to write the report to disk.
- To test rollups and Day 30 / 60 / 90 gate transitions offline without a live token (zero network calls), pass `--offline` and `--snapshot <file>`:

```bash
npm run pinterest:report -- \
  --offline \
  --snapshot /tmp/pinterest-analytics-snapshot.json \
  --log /tmp/pinterest-publish-log.jsonl \
  --checkpoint 90 \
  --format markdown
```
