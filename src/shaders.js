// Loads the GLSL sources from /shaders/*.glsl and re-exports them under the same names as before,
// so the materials in archive.js / path.js / scene.js don't change. Every material is a
// THREE.ShaderMaterial, so the scene fog, tone mapping and colour space still apply (via three's
// `#include <chunk>` shader chunks, which three resolves itself).
//
// Our own shared code uses the quoted form, `#include "file.glsl"`, which is resolved here.
//
//   cabinet   vertex: scales a unit box by row-count-driven size (+ grow-in animation)
//             fragment: brushed metal, Fresnel edge glow, pulse by query frequency, dim/active/visited states
//   drawer    vertex: slide-out displacement along the cabinet's forward axis
//             fragment: procedural handle + card slot, seams glow when open
//   folder    vertex: rides the drawer and rises out of it on arrival; fragment: glowing manila folder
//   label     vertex: stays attached to the cabinet top during grow-in
//             fragment: emissive table name card with state-driven glow and fog
//   cable     fragment: pulse travelling along the FK cable using a time uniform, on during a JOIN
//   path      fragment: animated chevrons scrolling toward the next stop
//   points    sprites for dust motes and the "row particles" that run along an active cable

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
