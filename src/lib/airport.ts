import * as THREE from "three/webgpu";
import { GROUND_Y } from "./terrain";

export function createAirport(scene: THREE.Scene) {
  const airport = new THREE.Group();
  airport.position.set(0, GROUND_Y, -6);

  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: number,
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshLambertMaterial({ color }),
    );
    mesh.position.set(x, y, z);
    airport.add(mesh);
  };

  box(2, 0.04, 16, 0, 0.02, 0, 0x33363b); // runway
  for (let z = -7; z <= 7; z += 2) {
    box(0.1, 0.02, 1, 0, 0.031, z, 0xffffff); // center line
  }
  box(3, 0.04, 6, 2.5, 0.02, 0, 0x55595f); // parking area
  box(1.5, 1, 4, 4.8, 0.5, 0, 0xd8dde3); // terminal
  box(0.4, 2, 0.4, 4.8, 1, 3.2, 0xc2c8d0); // control tower
  box(0.8, 0.4, 0.8, 4.8, 2.2, 3.2, 0x3b6f96); // tower windows

  scene.add(airport);
}
