# The Archive

**CS 4361 Computer Graphics, final project.** Eric Tran & Aakrist Godar

A database you can walk through. Every table is a file cabinet in a dark, foggy room. Cabinet height comes from the row count, the glow comes from how often queries hit the table, and foreign keys are glowing cables strung between cabinets. Type a query and the room shows you the way: a path of chevrons lights up on the floor, the right drawer slides open, and on a JOIN the cable pulses as you cross to the next table.

![The Archive](docs/screenshot.png)

## Run it

The app is static (Three.js is vendored, no build step), but browsers block `fetch()` from `file://`, so serve the folder:

```sh
npm start            # python3 -m http.server 8000
# then open http://localhost:8000
```

It also runs as-is on GitHub Pages (`.nojekyll` is included). Needs a browser with WebGL 2 (recent Chrome, Edge, Firefox or Safari).

Tests for the query parser and data pipeline: `npm test` (Node 18+).

URL options: `?mode=auto` starts in auto-tour, `?schema=<url>&log=<url>` loads other JSON files.

## Use it

| Input | What it does |
| --- | --- |
| Click the room, then `W A S D` / arrows | Walk in first person (`Shift` runs, `Esc` frees the mouse) |
| Click a cabinet | Inspect panel: columns, row count, indexes, foreign keys |
| Query console + **Run** (`Ctrl/Cmd+Enter`) | Play a `SELECT` back as a guided tour |
| Presets menu | One-click example queries (1 to 5 stops) |
| `T` / **Auto-tour** | The camera glides along the path for you (good for demos) |
| `N`, `R` | Skip to the next stop, reset the playback |
| `/` | Jump to the query console |
| `H` | Help |
| **Bloom** checkbox | Turn the glow post-processing off on slow machines |

### What you are looking at

| Database concept | What you see |
| --- | --- |
| Table | File cabinet with the table name on its label |
| Row count | Cabinet height and drawer count/size (log scale) |
| Query frequency | Glow intensity and pulse speed |
| Foreign key | Glowing cable between two cabinets |
| `SELECT` | Floor path to the cabinet, then a drawer slides open |
| `JOIN` | Both cabinets light up and a pulse (plus row particles) runs along the cable |

Amber is the current stop, green is already visited, and the other cabinets dim during playback.

### Query grammar

Playback uses a deliberately fixed grammar so parsing stays predictable:

```
SELECT ... FROM table [alias]
  { [INNER|LEFT|RIGHT|FULL|CROSS|NATURAL] JOIN table [alias] [ON a.col = b.col [AND ...] | USING (col)] }
  [WHERE | GROUP BY | ORDER BY | HAVING | LIMIT ...]
```

Subqueries, CTEs, comma joins and non-`SELECT` statements are rejected with a message. Unknown tables list the available ones, and joins on columns without a declared foreign key still play but warn that there is no cable to follow.

## Your own data

`Load JSON` in the top bar accepts a `schema.json` and/or `querylog.json`. Formats are described at the top of `src/data.js`; `data/schema.json` is the e-commerce sample (12 tables, 14 drawn foreign keys plus one self-reference) and `data/examples/library.json` is a second dataset. To export a real PostgreSQL database, see `tools/export_postgres.sql` (this covers the "live database" stretch goal as an export, so the site stays static).

## Project layout

```
index.html          page and UI markup
css/style.css       UI styling
src/main.js         entry point, input, frame loop
src/data.js         schema + query log -> normalized model
src/query.js        fixed-grammar SQL parser -> ordered stops
src/playback.js     query state machine (guiding / arrived / done)
src/archive.js      cabinets, drawers, folders, cables
src/nav.js          nav grid + A*, first-person controls, auto-tour
src/path.js         floor guidance ribbon
src/scene.js        renderer, room, fog, bloom
src/ui.js           inspect panel, console, minimap
shaders/*.glsl      all GLSL (cabinet, drawer, folder, label, cable, path, points)
vendor/             Three.js and the addons we use
tests/, tools/      parser tests, PostgreSQL export
```
