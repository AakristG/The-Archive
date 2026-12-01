// Loads the GLSL sources from /shaders/*.glsl and re-exports them under the same names as before,
// so the materials in archive.js / path.js / scene.js don't change. Every material is a

const SHADER_DIR = new URL('../shaders/', import.meta.url);
const cache = new Map();

async function fetchText(file) {
  if (!cache.has(file)) {
    cache.set(file, fetch(new URL(file, SHADER_DIR)).then((res) => {
      if (!res.ok) throw new Error(`Could not load shader ${file} (${res.status})`);
      return res.text();
    }));
  }
  return cache.get(file);
}

async function load(file, seen = new Set()) {
  if (seen.has(file)) throw new Error(`Circular #include of ${file}`);
  seen.add(file);
  const src = await fetchText(file);
  const parts = await Promise.all(src.split('\n').map((line) => {
    const m = line.match(/^\s*#include\s+"([^"]+)"\s*$/);
    return m ? load(m[1], new Set(seen)) : line;
  }));
  return parts.join('\n');
}

const [
  cabinetVertex, cabinetFragment,
  drawerVertex, drawerFragment,
  folderVertex, folderFragment,
  labelVertex, labelFragment,
  cableVertex, cableFragment,
  pathVertex, pathFragment,
  pointsVertex, pointsFragment,
] = await Promise.all(
  ['cabinet', 'drawer', 'folder', 'label', 'cable', 'path', 'points']
    .flatMap((name) => [`${name}.vert.glsl`, `${name}.frag.glsl`])
    .map((file) => load(file)),
);

export {
  cabinetVertex, cabinetFragment,
  drawerVertex, drawerFragment,
  folderVertex, folderFragment,
  labelVertex, labelFragment,
  cableVertex, cableFragment,
  pathVertex, pathFragment,
  pointsVertex, pointsFragment,
};
