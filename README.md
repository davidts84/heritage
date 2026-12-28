# Our Family Archive

A static genealogy web app separated cleanly from its JSON database so new ancestors, relatives, documents, places, and timeline entries can be added without editing HTML or JavaScript.

## Project Structure

- `data/family-db.json` — Single source of truth for all people, relationships, documents, archival transcripts (`snapshots`), source collections (`artifacts`), `timeline`, `places`, `migrationArcs`, and the `summary` monograph.
- `data/schema.json` — JSON Schema describing the structure of `data/family-db.json`.
- `index.html` — Clean HTML shell (no embedded family data).
- `styles.css` — Custom styling.
- `app.js` — Application logic that fetches `data/family-db.json` and dynamically builds the Full Family tree, Fan Chart (for David, Inna, or Elon), Person Dossiers & Sub-Trees, Search, Map, Timeline, Artifacts, Summary, and GEDCOM/JSON/CSV exports.
- `scripts/validate-db.mjs` — Zero-dependency validator to check `data/family-db.json` after making edits.

## Running Locally

Because browsers restrict `fetch()` on `file://` URLs, start a local static server from this folder:

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000).

*(If you open `index.html` directly from Finder, the page also provides a one-click file picker to load `data/family-db.json`.)*

## Adding New Information

Edit `data/family-db.json` directly:

1. **Add a person**: Add a new entry under `"people"` with a unique snake_case key (matching `"id"`), and link `"fatherId"`, `"motherId"`, and `"spouseIds"`. The Full Family view, Fan Chart, Person Sub-Trees, Search, and GEDCOM/JSON/CSV exports update automatically.
2. **Attach documents or transcripts**: Add entries to a person's `"docs"` array. Reusable long transcripts can be stored once under `"snapshots"` and referenced by `"snapshotId"`.
3. **Add places, timeline events, or archives**: Append to `"places"`, `"migrationArcs"`, `"timeline"`, or `"artifacts"`.

After editing, verify referential integrity:

```bash
node scripts/validate-db.mjs
```
