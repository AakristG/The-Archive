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
