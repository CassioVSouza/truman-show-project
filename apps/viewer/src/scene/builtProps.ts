// Low-poly models for built structures and garden plots (decision 64). Lit materials, so they follow
// the scene's day/night lighting. Rebuilt only when the mapped objects change.
import * as THREE from "three";
import type { BuiltObjects, BuiltPlot, BuiltStructure } from "./builtMap";

const WOOD = 0x7a5230;
const WOOD_WORN = 0x5b4d40;
const BARK = 0x6b4a2b;
const STONE = 0x8d8f91;
const STONE_WORN = 0x6f7172;
const SOIL = 0x4a3524;
const mat = (color: number) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1 });

function box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  return m;
}
function pole(h: number, color: number, x: number, z: number, lean = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, h, 5), mat(color));
  m.position.set(x, h / 2, z);
  m.rotation.z = lean;
  return m;
}

export function buildStructure(s: BuiltStructure): THREE.Group {
  const g = new THREE.Group();
  const wood = s.ruin ? WOOD_WORN : WOOD;
  if (s.kind === "lean_to") {
    if (s.ruin) {
      g.add(pole(1.0, wood, -0.7, -0.5, 0.5), pole(0.6, wood, 0.7, 0.4, -0.9));
      const roof = box(1.6, 0.06, 1.1, WOOD_WORN, 0, 0.12, 0.1);
      roof.rotation.set(0.12, 0.3, 0.1);
      g.add(roof);
    } else {
      g.add(pole(1.5, wood, -0.8, -0.6), pole(1.5, wood, 0.8, -0.6));
      g.add(pole(0.8, wood, -0.8, 0.6), pole(0.8, wood, 0.8, 0.6));
      const roof = box(1.9, 0.07, 1.5, BARK, 0, 1.15, 0);
      roof.rotation.x = 0.5;
      g.add(roof);
      g.add(box(1.7, 0.7, 0.05, BARK, 0, 0.45, -0.62));
    }
  } else if (s.kind === "windbreak") {
    const n = s.ruin ? 3 : 7;
    for (let i = 0; i < n; i++) {
      const h = s.ruin ? 0.25 + (i % 2) * 0.2 : 0.95 + (i % 3) * 0.08;
      g.add(pole(h, wood, -1.0 + (i * 2.0) / Math.max(1, n - 1), 0, s.ruin ? 0.8 - i * 0.7 : 0));
    }
    if (!s.ruin) g.add(box(2.1, 0.5, 0.05, BARK, 0, 0.55, 0));
  } else if (s.ruin) {
    g.add(
      box(0.3, 0.2, 0.25, STONE_WORN, 0.6, 0.1, 0.3),
      box(0.25, 0.15, 0.2, STONE_WORN, -0.5, 0.08, -0.2),
      box(0.35, 0.12, 0.3, STONE_WORN, 0, 0.06, 0),
    );
  } else {
    [0.28, 0.22, 0.17, 0.12].forEach((r, i) => {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mat(STONE));
      m.position.set((i % 2) * 0.04, 0.12 + i * 0.22, 0);
      g.add(m);
    });
  }
  if (!s.ruin && s.integrity < 0.4) g.rotation.z = 0.05;
  g.userData.id = s.id;
  return g;
}

export function buildPlot(p: BuiltPlot): THREE.Group {
  const g = new THREE.Group();
  g.add(box(0.8, 0.08, 0.8, SOIL, 0, 0.04, 0));
  const spots = [0, 1, 2, 3].map(
    (i) => [-0.25 + (i % 2) * 0.5, -0.25 + Math.floor(i / 2) * 0.5] as const,
  );
  const plant = (h: number, color: number) => {
    for (const [x, z] of spots) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.07, h, 5), mat(color));
      c.position.set(x, 0.08 + h / 2, z);
      g.add(c);
    }
  };
  if (p.stage === "young") plant(0.12, 0x6fae4f);
  else if (p.stage === "growing") plant(0.3, 0x4f9a3f);
  else if (p.stage === "ripe") {
    plant(0.42, 0x3f8a35);
    for (const [x, z] of spots) {
      const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.06, 5, 4), mat(0xd9683a));
      fruit.position.set(x, 0.55, z);
      g.add(fruit);
    }
  } else {
    spots.forEach(([x, z], i) => {
      const s = pole(0.2, 0x7b6a3c, x, z, i % 2 ? 0.9 : -0.9);
      s.position.y += 0.08;
      g.add(s);
    });
  }
  g.userData.id = p.id;
  return g;
}

export class BuiltProps {
  readonly root = new THREE.Group();
  private key = "";

  sync(objects: BuiltObjects, floorY: (x: number, z: number) => number): void {
    const key = JSON.stringify(objects);
    if (key === this.key) return;
    this.key = key;
    this.clear();
    for (const s of objects.structures) {
      const m = buildStructure(s);
      m.position.set(s.x, floorY(s.x, s.z), s.z);
      m.rotation.y = (s.x * 7.3 + s.z * 3.1) % Math.PI;
      this.root.add(m);
    }
    for (const p of objects.plots) {
      const m = buildPlot(p);
      m.position.set(p.x, floorY(p.x, p.z), p.z);
      this.root.add(m);
    }
  }

  private clear(): void {
    for (const child of [...this.root.children]) {
      this.root.remove(child);
      child.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    }
  }

  dispose(): void {
    this.clear();
  }
}
