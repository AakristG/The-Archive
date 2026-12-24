# The Archive
 
**A relational database you can walk through in your browser.**
 
The Archive turns a database schema into a dark, foggy room full of glowing file cabinets. Every table is a cabinet, every foreign key is a cable strung between two cabinets, and every query becomes a guided walk through the data. Type a `SELECT` statement and a lit path appears on the floor, the cabinet you need lights up, and a drawer slides open when you arrive.
 
Built with Three.js and custom GLSL shaders by **Eric Tran** and **Aakrist Godar** as the final project for CS 4361 Computer Graphics.
 
## Features
 
* **Explorable schema.** Walk the room in first person with smooth movement and collision, or let the auto tour move the camera for you.
* **Query playback.** Run a query and visit each table in the order it appears in the statement.
* **Visible joins.** Both cabinets light up and the cable between them pulses while particles stream toward the next table.
* **Table inspector.** Click any cabinet to see its columns, row count, indexes and foreign keys.
* **Live minimap.** Track your position, your heading and the route to the next stop.
* **Your own data.** Load a schema and query log as JSON, or export both from PostgreSQL with the included script.
* **No build step.** Three.js ships with the repository, so there are no packages to install.
 
## How to Read the Room
 
| Database concept | What you see |
| --- | --- |
| Table | A file cabinet with the table name on its label |
| Row count | Cabinet height on a logarithmic scale, with more drawers on taller cabinets |
| Query frequency | The strength of the blue glow and the speed of its pulse |
| Foreign key | A glowing cable between two cabinets |
| `SELECT` | A lit floor path to the cabinet and an open drawer on arrival |
| `JOIN` | A pulsing cable that leads to the next cabinet |
 
During playback, amber marks the current stop and green marks the stops you have already visited. Cabinets outside the query dim into the background.
 
## Getting Started
 
### Requirements
 
* A recent version of Chrome, Edge, Firefox or Safari with WebGL 2
* Python 3 to run the local server
* Node.js 18 or newer to use the npm scripts and run the tests
 
### Run the project
 
```sh
git clone https://github.com/AakristG/The-Archive.git
cd The-Archive
npm start
```
 
Then open <http://localhost:8000> in your browser.
 
If you do not have Node.js, run `python3 -m http.server 8000` in place of `npm start`. The project must be served over HTTP because browsers block the data and shader files when `index.html` is opened directly from disk.
 
## Controls
 
| Input | Action |
| --- | --- |
| Click the room | Capture the mouse and look around |
| `W` `A` `S` `D` or arrow keys | Walk |
| `Shift` | Run |
| Click a cabinet | Open the table inspector |
| `Esc` | Release the mouse |
| `/` | Jump to the query console |
| `Ctrl` + `Enter` or `Cmd` + `Enter` | Run the query |
| `T` | Switch between manual mode and the auto tour |
| `N` | Move on to the next stop |
| `R` | Reset playback |
| `H` | Show or hide help |
 
If the frame rate drops on a slower machine, turn off **Bloom** in the top bar.
 
## Writing Queries
 
Pick a preset from the query console or write your own. Here is an example that works with the sample data.
 
```sql
SELECT c.full_name, o.order_id, o.total
FROM customers c
JOIN orders o ON o.customer_id = c.customer_id
WHERE c.customer_id = 1042;
```
 
The Archive visualizes the route a query takes through the schema. It does not connect to a database or return rows.
 
| Supported | Not supported |
| --- | --- |
| `SELECT` from one table with an optional alias | `INSERT`, `UPDATE`, `DELETE` and other statements |
| `INNER`, `LEFT`, `RIGHT`, `FULL`, `CROSS` and `NATURAL` joins | Joins written as a list of tables separated by commas |
| Join conditions with `ON` or `USING` | Subqueries and common table expressions |
| `WHERE`, `GROUP BY`, `HAVING`, `ORDER BY` and `LIMIT` | `UNION`, `INTERSECT` and `EXCEPT` |
 
Unsupported queries return a clear message that explains the problem. A join on columns without a declared foreign key still plays, and the console warns you that there is no cable to follow.
 
## Using Your Own Data
 
The project opens with a sample online store that has 12 tables. A smaller library dataset is available in `data/examples/library.json`. To switch datasets, select **Load JSON** in the top bar and choose a schema file, a query log file or both.
 
### Schema file
 
Each table needs a `name` and a `rowCount`. All other table fields are optional. Tables without a `position` are arranged in a grid automatically.
 
```json
{
  "name": "My Database",
  "tables": [
    {
      "name": "authors",
      "rowCount": 1200,
      "primaryKey": ["author_id"],
      "columns": [
        { "name": "author_id", "type": "INT" },
        { "name": "name", "type": "VARCHAR(100)" }
      ]
    },
    {
      "name": "books",
      "rowCount": 45000,
      "primaryKey": ["book_id"],
      "columns": [
        { "name": "book_id", "type": "INT" },
        { "name": "author_id", "type": "INT" }
      ]
    }
  ],
  "foreignKeys": [
    {
      "from": { "table": "books", "column": "author_id" },
      "to": { "table": "authors", "column": "author_id" }
    }
  ]
}
```
 
### Query log file
 
The `calls` value controls how brightly each table glows. Entries in `presets` appear in the query console menu.
 
```json
{
  "presets": [
    { "label": "Browse books", "sql": "SELECT * FROM books LIMIT 10;" }
  ],
  "queries": [
    { "sql": "SELECT * FROM books WHERE book_id = $1", "calls": 5400 }
  ]
}
```
 
### Export from PostgreSQL
 
The included script reads the `public` schema and writes both files. The query log export requires the `pg_stat_statements` extension.
 
```sh
psql -X -At -d your_database -f tools/export_postgres.sql > schema.json
psql -X -At -d your_database -v part=log -f tools/export_postgres.sql > querylog.json
```
 
Add `-v schema=your_schema` to the first command to export a different schema. Review the query log before you share it, since it contains SQL text from your database.
 
## How It Works
 
1. **Load.** The schema and query log are combined into one model that drives every visual in the room.
2. **Build.** Cabinets, drawers, labels and cables are generated from that model and drawn with custom GLSL shaders.
3. **Parse.** The query parser turns a `SELECT` statement into an ordered list of stops and matches each join to a foreign key.
4. **Navigate.** The A* algorithm finds a route around the cabinets, and the result becomes the glowing path on the floor.
5. **Play.** A small state machine guides you to each stop, opens a drawer and moves on until the query is complete.
 
## Testing
 
```sh
npm test
```
 
The tests cover the query parser and the data model with the test runner built into Node.js.
 
