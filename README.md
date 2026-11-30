# The Archive

**CS 4361 Computer Graphics, final project.** Eric Tran & Aakrist Godar

A database you can walk through. Every table is a file cabinet in a dark, foggy room. Cabinet height comes from the row count, the glow comes from how often queries hit the table, and foreign keys are glowing cables strung between cabinets. Type a query and the room shows you the way: a path of chevrons lights up on the floor, the right drawer slides open, and on a JOIN the cable pulses as you cross to the next table.

![The Archive: following the floor path to the products cabinet](docs/screenshot.png)

Built with plain Three.js (r187) and hand-written GLSL. There's no build step, so the folder runs as-is on GitHub Pages.

## Run it locally

Browsers block `fetch()` from `file://` pages, so serve the folder:

```bash
cd the-archive
python3 -m http.server 8000      # or: npm start
# open http://localhost:8000
```

Any static server works (`npx serve`, VS Code Live Server, …).

## Deploy to GitHub Pages

1. Push this folder to a GitHub repo (the files go at the repo root).
2. Repo **Settings → Pages → Build and deployment → Source: Deploy from a branch**, then pick `main` / `/ (root)`.
3. The site appears at `https://<user>.github.io/<repo>/`.

Three.js is vendored in `vendor/`, so the site doesn't depend on a CDN during the live demo.

## Using it

| Input | Action |
|---|---|
| Click the room | Capture the mouse (manual mode) |
| `W A S D` / arrows, mouse | Walk and look. `Shift` runs |
| Click a cabinet | Inspect panel: columns (PK/FK), row count, query calls, indexes, relationships |
| Query console → **Run** or `Ctrl/Cmd+Enter` | Play back a query |
| **Presets** | Seven ready-made SELECT and JOIN tours |
| **Auto-tour** / `T` | The camera glides to each stop for you (good for the live demo) |
| `N` / `R` | Skip to the next stop / reset |
| `/` | Jump to the console. `H` shows help, `Esc` frees the mouse |
| **Load JSON** | Swap in your own schema and query log (try `data/examples/library.json`) |
| **Bloom** | Turn the glow post-processing off on slow machines |

URL options: `?mode=auto` starts in auto-tour. `?schema=path.json&log=path.json` loads other data files.

### Query grammar (fixed on purpose)

```
SELECT … FROM table [alias]
  { [INNER|LEFT|RIGHT|FULL [OUTER]|CROSS|NATURAL] JOIN table [alias] [ON a.col = b.col [AND …] | USING (col)] }
  [WHERE … | GROUP BY … | ORDER BY … | HAVING … | LIMIT …] [;]
```

The query becomes an ordered list of stops (for example `customers → orders → order_items`). Each JOIN finds the declared foreign key that matches its `ON` columns, and that FK's cable is the one that pulses. A JOIN on columns that aren't a foreign key still plays, but you get a warning and there's no cable to follow. Subqueries, CTEs and comma joins get a clear error message.

## Data format

`data/schema.json`
```jsonc
{
  "name": "Sample E-commerce Store",
  "tables": [
    { "name": "orders", "rowCount": 212540, "position": [-4, -2],      // position [x, z, rotY] is optional
      "primaryKey": ["order_id"],
      "columns": [{ "name": "order_id", "type": "BIGINT" }, …],
      "indexes": [{ "name": "orders_pkey", "columns": ["order_id"], "unique": true }] }
  ],
  "foreignKeys": [ { "from": { "table": "orders", "column": "customer_id" }, "to": { "table": "customers", "column": "customer_id" } } ]
}
```

`data/querylog.json`
```jsonc
{ "presets": [ { "label": "A customer's orders (JOIN)", "sql": "SELECT …" } ],
  "queries": [ { "sql": "SELECT * FROM products WHERE product_id = $1", "calls": 184220 } ] }
```

A table's glow is `sqrt(calls touching the table / calls of the hottest table)`. Tables without a `position` are placed on a grid automatically. You can also load a single combined file shaped `{ "schema": {…}, "queryLog": {…} }`.

### From a real PostgreSQL database

`tools/export_postgres.sql` writes both files from a live database. It reads the system catalogs for structure, `pg_stat_user_tables.n_live_tup` for row counts, and `pg_stat_statements` for the query log:

```bash
psql -X -A -t -v schema=public -v part=schema -f tools/export_postgres.sql -o data/schema.json   "dbname=mydb"
psql -X -A -t -v part=log                     -f tools/export_postgres.sql -o data/querylog.json "dbname=mydb"
```

The query-log export needs the `pg_stat_statements` extension loaded. See the PostgreSQL docs: [pg_stat_statements](https://www.postgresql.org/docs/current/pgstatstatements.html) and [the cumulative statistics views](https://www.postgresql.org/docs/current/monitoring-stats.html).

## Project layout

```
index.html            UI shell + import map (three → vendor/)
css/style.css
src/
  main.js             wiring + frame loop
  data.js             JSON loading, validation, frequency from the query log
  query.js            fixed-grammar SQL parser → ordered stops + FK edges
  playback.js         query state machine: idle → guiding → arrived → … → done
  archive.js          cabinets (body, drawers, folders, labels), FK cables, row particles
  shaders.js          all GLSL (cabinet, drawer, folder, cable, floor path, points)
  path.js             floor-path ribbon geometry
  nav.js              A* nav grid, first-person controls + collision, auto-tour camera
  scene.js            renderer, room, lamps, fog, dust, bloom
  ui.js               inspect panel, stop chips, minimap, FPS
data/                 sample schema, query log, examples/library.json
tools/export_postgres.sql
tests/query.test.mjs  parser + data tests:  npm test
vendor/               three.js r187 (MIT) + the addons used
```

## Who did what

| | Eric Tran (shaders & UI) | Aakrist Godar (data & navigation) |
|---|---|---|
| Owns | `scene.js`, `shaders.js`, `archive.js`, `path.js`, `ui.js`, `css/` | `data.js`, `query.js`, `playback.js`, `nav.js`, `tools/` |
| Integration points | Cabinet positions → navigation waypoints | Query state → cable and path shaders |

Edit this table if the real split ends up different.

## Credits

Three.js © three.js authors (MIT, see `vendor/THREE-LICENSE`). The sample data is invented.
