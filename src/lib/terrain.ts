import { SimplexNoise } from "three/addons/math/SimplexNoise.js";
import * as THREE from "three/webgpu";

const SIZE = 20; // tile width
const SEGMENTS = 32; // detail per tile
const GRID = 5; // 5 x 5 tiles
export const GROUND_Y = -5;
const PEAK = 4; // tallest mountain

const noise = new SimplexNoise();
const mod = (n: number, m: number) => ((n % m) + m) % m;

function heightAt(x: number, z: number) {
  const n =
    noise.noise(x * 0.05, z * 0.05) * 0.7 +
    noise.noise(x * 0.15, z * 0.15) * 0.3;
  // 0 at the airport, rising to full mountains 15 units away
  const edge = Math.max(Math.abs(x) - 7, Math.abs(z + 6) - 11);
  const flat = THREE.MathUtils.smoothstep(edge, 0, 15);
  return Math.pow(Math.max(0, n), 1.5) * PEAK * flat;
}

export function createTerrain(scene: THREE.Scene) {
  const material = new THREE.MeshLambertMaterial({
    color: 0x5f7f5a,
    flatShading: true,
  });

  const tiles = Array.from({ length: GRID * GRID }, (_, k) => {
    const geometry = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS);
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    return { mesh, i: k % GRID, j: Math.floor(k / GRID), gx: NaN, gz: NaN };
  });

  // reshapes at most `limit` tiles per call, to avoid stutter
  function update(x: number, z: number, limit = 1) {
    const startX = Math.round(x / SIZE) - Math.floor(GRID / 2);
    const startZ = Math.round(z / SIZE) - Math.floor(GRID / 2);

    for (const t of tiles) {
      const gx = startX + mod(t.i - startX, GRID);
      const gz = startZ + mod(t.j - startZ, GRID);
      if (gx === t.gx && gz === t.gz) continue;

      t.gx = gx;
      t.gz = gz;
      t.mesh.position.set(gx * SIZE, GROUND_Y, gz * SIZE);

      const pos = t.mesh.geometry.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        pos.setY(v, heightAt(pos.getX(v) + gx * SIZE, pos.getZ(v) + gz * SIZE));
      }
      pos.needsUpdate = true;
      t.mesh.geometry.computeBoundingSphere();

      if (--limit <= 0) return;
    }
  }

  update(0, 0, tiles.length); // build everything once
  return { update };
}
