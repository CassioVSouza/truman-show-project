// Low-poly models and ground treatments for the expansion layer (decisions 52-53): seven places and
// the new node kinds. Pure render: everything derives from the places in the snapshot plus the
// deterministic extras of @truman/world. Absent places mean nothing is built (old payloads).
import { generateExtras, type Place, type ResourceNode } from "@truman/world";
import * as THREE from "three";
import type { SceneryFootprint } from "./sceneryClearance";

export interface ExpansionBuild {
  group: THREE.Group;
  /** Solid decor that must disappear when a walkable route crosses it (decisions 38/40). */
  scenery: { footprints: SceneryFootprint[]; meshes: THREE.InstancedMesh[] }[];
  waters: THREE.Mesh[];
  /** Nodes of kinds the base renderer already knows (flat ground places only). */
  baseKindNodes: ResourceNode[];
  /** Conifers to hand to the shared pine builder (with ground height). */
  pines: { x: number; y: number; z: number }[];
}

const HILL_HEIGHT = 1.4;
const FLAT_Y = 0.03;

/** Layer number encoded in place ids (`meadow_1`), used to ask the generator for matching nodes. */
function layerOf(places: readonly Place[]): number {
  let layer = 0;
  for (const p of places) {
    const n = Number(p.id.split("_").pop());
    if (Number.isFinite(n)) layer = Math.max(layer, n);
  }
  return layer;
}

export function expansionNodes(seed: number, places: readonly Place[]): ResourceNode[] {
  if (places.length === 0) return [];
  const layer = layerOf(places);
  if (layer < 1) return [];
  const ids = new Set(places.map((p) => `${p.id}_`));
  return generateExtras(seed, layer).nodes.filter((n) => [...ids].some((i) => n.id.startsWith(i)));
}

/** Ground height of the hill mound (0 elsewhere): characters and nodes stand on it. */
export function hillFloorY(places: readonly Place[], x: number, z: number): number {
  let y = 0;
  for (const p of places) {
    if (p.type !== "hill") continue;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.radius) y = Math.max(y, HILL_HEIGHT * 0.5 * (1 + Math.cos((Math.PI * d) / p.radius)));
  }
  return y;
}

function rngOf(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mat = (color: number, roughness = 0.9): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness, flatShading: true });

const wobble = (a: number, seed: number): number =>
  1 +
  Math.sin(a * 3 + seed) * 0.08 +
  Math.cos(a * 5 - seed * 1.7) * 0.05 +
  Math.sin(a * 2 + seed * 0.5) * 0.06;

/** Irregular vertex-coloured disc centred on the origin; `heightAt(d)` raises it (hill). */
function groundDisc(
  radius: number,
  seed: number,
  y: number,
  inner: number,
  edge: number,
  rings = 1,
  heightAt: (d: number) => number = () => 0,
): THREE.BufferGeometry {
  const segs = 28;
  const ci = new THREE.Color(inner);
  const ce = new THREE.Color(edge);
  const c = new THREE.Color();
  const pos: number[] = [0, y + heightAt(0), 0];
  const col: number[] = [ci.r, ci.g, ci.b];
  const idx: number[] = [];
  for (let r = 1; r <= rings; r++) {
    const f = r / rings;
    c.copy(ci).lerp(ce, f);
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const rr = radius * f * wobble(a, seed);
      pos.push(Math.cos(a) * rr, y + heightAt(radius * f), Math.sin(a) * rr);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < segs; i++) idx.push(0, 1 + ((i + 1) % segs), 1 + i);
  for (let r = 1; r < rings; r++) {
    const a0 = 1 + (r - 1) * segs;
    const a1 = 1 + r * segs;
    for (let i = 0; i < segs; i++) {
      const n = (i + 1) % segs;
      idx.push(a0 + i, a0 + n, a1 + i, a0 + n, a1 + n, a1 + i);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

const groundMat = (): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

export function buildExpansion(
  seed: number,
  places: readonly Place[],
  nodes: readonly ResourceNode[],
): ExpansionBuild {
  const out: ExpansionBuild = {
    group: new THREE.Group(),
    scenery: [],
    waters: [],
    baseKindNodes: [],
    pines: [],
  };
  const g = out.group;
  const rng = rngOf(seed ^ 0x5eed);
  const floorY = (x: number, z: number): number => hillFloorY(places, x, z);
  const nearNode = (x: number, z: number, pad: number): boolean =>
    nodes.some((n) => Math.hypot(n.x - x, n.z - z) < pad);
  const dummy = new THREE.Object3D();

  /** Random point inside a place keeping `pad` from every node. */
  const spot = (p: Place, frac: number, pad: number): { x: number; z: number } | null => {
    for (let k = 0; k < 14; k++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * p.radius * frac;
      const x = p.x + Math.sin(a) * r;
      const z = p.z + Math.cos(a) * r;
      if (!nearNode(x, z, pad)) return { x, z };
    }
    return null;
  };

  const scatter = (
    p: Place,
    count: number,
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    opts: {
      frac?: number;
      pad?: number;
      solid?: number; // footprint radius when the item blocks walking
      shade?: number[];
      place: (o: THREE.Object3D, x: number, z: number, y: number) => void;
    },
  ): void => {
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i < count; i++) {
      const s = spot(p, opts.frac ?? 0.9, opts.pad ?? 0.8);
      if (s) pts.push(s);
    }
    if (pts.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, material, pts.length);
    const col = new THREE.Color();
    pts.forEach((s, i) => {
      opts.place(dummy, s.x, s.z, floorY(s.x, s.z));
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      if (opts.shade) {
        col.setHex(opts.shade[Math.floor(rng() * opts.shade.length)] ?? 0xffffff);
        inst.setColorAt(i, col);
      }
    });
    inst.castShadow = opts.solid !== undefined;
    g.add(inst);
    if (opts.solid !== undefined) {
      out.scenery.push({
        footprints: pts.map((s) => ({ x: s.x, z: s.z, radius: opts.solid as number })),
        meshes: [inst],
      });
    }
  };

  const ground = (
    p: Place,
    scale: number,
    y: number,
    inner: number,
    edge: number,
    rings = 1,
    heightAt?: (d: number) => number,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(
      groundDisc(p.radius * scale, seed + p.x, y, inner, edge, rings, heightAt),
      groundMat(),
    );
    m.position.set(p.x, 0, p.z);
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  // ---------- places ----------
  for (const p of places) {
    switch (p.type) {
      case "meadow": {
        ground(p, 1.15, FLAT_Y, 0x7d9a4a, 0x587a3c);
        for (let k = 0; k < 3; k++) {
          const s = spot(p, 0.7, 1);
          if (s) {
            const patch = new THREE.Mesh(
              groundDisc(1.6 + rng(), seed + k, 0, 0x93ad55, 0x7d9a4a),
              groundMat(),
            );
            patch.position.set(s.x, FLAT_Y + 0.01 * (k + 1), s.z);
            g.add(patch);
          }
        }
        scatter(p, 26, new THREE.CylinderGeometry(0.012, 0.016, 0.34, 4), mat(0x4f7a3a), {
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.17, z);
            o.rotation.set(0, 0, 0);
            o.scale.set(1, 0.8 + rng() * 0.6, 1);
          },
        });
        scatter(p, 70, new THREE.IcosahedronGeometry(0.06, 0), mat(0xffffff, 0.7), {
          shade: [0xf2f0e4, 0xf0d24a, 0xb48ad2, 0xe58aa4, 0xf6f6ee],
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.33 + rng() * 0.08, z);
            o.rotation.set(rng(), rng() * 3, rng());
            o.scale.set(1, 0.7, 1);
          },
        });
        scatter(p, 32, new THREE.ConeGeometry(0.2, 0.7, 4), mat(0x8fa655), {
          shade: [0x8fa655, 0x9cb060, 0x7f9a4c],
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.3, z);
            o.rotation.set((rng() - 0.5) * 0.3, rng() * 3, (rng() - 0.5) * 0.3);
            o.scale.setScalar(0.7 + rng() * 0.8);
          },
        });
        break;
      }
      case "birch_grove": {
        ground(p, 1.2, FLAT_Y, 0x8d7d45, 0x62633a);
        scatter(p, 110, new THREE.PlaneGeometry(0.16, 0.12), mat(0xffffff, 0.95), {
          frac: 1.1,
          pad: 0.3,
          shade: [0xd4b640, 0xc28a2e, 0xa8802e, 0xe0c552],
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.045, z);
            o.rotation.set(-Math.PI / 2, 0, rng() * 6.28);
            o.scale.setScalar(0.8 + rng() * 0.6);
          },
        });
        scatter(p, 16, new THREE.ConeGeometry(0.2, 0.55, 5), mat(0x5f8a3a), {
          pad: 1,
          solid: 0.3,
          shade: [0x5f8a3a, 0x6b9444, 0x547f35],
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.26, z);
            o.rotation.set((rng() - 0.5) * 0.5, rng() * 6, (rng() - 0.5) * 0.5);
            o.scale.set(1.3, 0.8 + rng() * 0.5, 1.3);
          },
        });
        break;
      }
      case "marsh": {
        ground(p, 1.2, FLAT_Y, 0x4f5c36, 0x394a2e);
        const puddleMat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          metalness: 0.5,
          roughness: 0.15,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        });
        for (let k = 0; k < 4; k++) {
          const rad = 0.8 + rng() * 0.8;
          const s = spot(p, 0.8, rad + 0.7);
          if (!s) continue;
          const w = new THREE.Mesh(groundDisc(rad, seed + k * 7, 0, 0x2f5560, 0x4f7a86), puddleMat);
          w.position.set(s.x, FLAT_Y + 0.025, s.z);
          g.add(w);
          out.waters.push(w);
        }
        scatter(p, 14, new THREE.DodecahedronGeometry(0.34, 0), mat(0x5d7a3a), {
          pad: 1,
          solid: 0.4,
          shade: [0x5d7a3a, 0x6a8741, 0x52703a],
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.1, z);
            o.rotation.set(0, rng() * 6, 0);
            o.scale.set(1.2, 0.6, 1.2);
          },
        });
        scatter(p, 12, new THREE.CylinderGeometry(0.018, 0.02, 0.9, 4), mat(0x5a432c), {
          pad: 0.9,
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.45, z);
            o.rotation.set((rng() - 0.5) * 0.15, 0, (rng() - 0.5) * 0.15);
          },
        });
        scatter(p, 12, new THREE.CylinderGeometry(0.045, 0.045, 0.2, 5), mat(0x6a3d22), {
          pad: 0.9,
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.98, z);
            o.rotation.set(0, 0, 0);
          },
        });
        break;
      }
      case "cave": {
        buildCave(p);
        break;
      }
      case "hill": {
        const h = (d: number): number =>
          HILL_HEIGHT * 0.5 * (1 + Math.cos((Math.PI * Math.min(d, p.radius)) / p.radius));
        ground(p, 1.0, 0.03, 0x8d8c55, 0x5f7240, 7, h);
        scatter(p, 16, new THREE.DodecahedronGeometry(0.32, 0), mat(0x7a7d80), {
          pad: 1,
          solid: 0.4,
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.08, z);
            o.rotation.set(rng(), rng() * 6, rng());
            o.scale.set(1.1, 0.6, 0.9 + rng() * 0.4);
          },
        });
        scatter(p, 26, new THREE.ConeGeometry(0.15, 0.4, 4), mat(0x8a5c8c), {
          shade: [0x8a5c8c, 0x9a6a96, 0x7a5280],
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.2, z);
            o.rotation.set(0, rng() * 6, 0);
            o.scale.setScalar(0.8 + rng() * 0.6);
          },
        });
        scatter(p, 30, new THREE.ConeGeometry(0.2, 0.5, 4), mat(0xa5a25e), {
          shade: [0xa5a25e, 0x948f50],
          place: (o, x, z, y) => {
            o.position.set(x, y + 0.22, z);
            o.rotation.set(0, rng() * 6, 0);
            o.scale.setScalar(0.7 + rng() * 0.7);
          },
        });
        break;
      }
      case "stone_ring": {
        ground(p, 1.1, FLAT_Y, 0x6c8049, 0x5a7040);
        const worn = new THREE.Mesh(
          groundDisc(p.radius * 0.62, seed + 3, 0, 0x8c8a6c, 0x74775a),
          groundMat(),
        );
        worn.position.set(p.x, FLAT_Y + 0.012, p.z);
        g.add(worn);
        const slab = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.06, 7), mat(0x8b8d8c));
        slab.position.set(p.x, FLAT_Y + 0.05, p.z);
        slab.receiveShadow = true;
        g.add(slab);
        break;
      }
      case "pond": {
        const bank = ground(p, 1.45, FLAT_Y, 0x6c5e42, 0x53603c);
        bank.name = "pond-bank";
        const waterGeo = groundDisc(p.radius, seed + 21, 0.045, 0x2f6a80, 0x5f9db8);
        const water = new THREE.Mesh(
          waterGeo,
          new THREE.MeshStandardMaterial({
            vertexColors: true,
            metalness: 0.78,
            roughness: 0.08,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4,
          }),
        );
        water.position.set(p.x, 0, p.z);
        g.add(water);
        out.waters.push(water);
        const stones = 9;
        const pts: SceneryFootprint[] = [];
        const inst = new THREE.InstancedMesh(
          new THREE.DodecahedronGeometry(0.34, 0),
          mat(0x6f757b),
          stones,
        );
        for (let i = 0; i < stones; i++) {
          const a = (i / stones) * Math.PI * 2 + rng() * 0.3;
          const r = p.radius * wobble(a, seed + 21) * (1.08 + rng() * 0.06);
          const x = p.x + Math.cos(a) * r;
          const z = p.z + Math.sin(a) * r;
          const s = 0.7 + rng() * 0.7;
          dummy.position.set(x, 0.07, z);
          dummy.rotation.set(rng() * 0.4, rng() * 6, rng() * 0.4);
          dummy.scale.set(s * 1.2, s * 0.6, s);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
          pts.push({ x, z, radius: 0.34 * s * 1.2 });
        }
        inst.castShadow = true;
        g.add(inst);
        out.scenery.push({ footprints: pts, meshes: [inst] });
        break;
      }
    }
  }

  function buildCave(p: Place): void {
    ground(p, 1.25, FLAT_Y, 0x84817a, 0x60634f);
    const inside = new THREE.Mesh(groundDisc(2.3, seed + 5, 0, 0x4b463d, 0x5f5a4d), groundMat());
    inside.position.set(p.x, FLAT_Y + 0.015, p.z);
    g.add(inside);
    // Rock wall in a C-shape that opens toward the cabin, so the middle stays walkable.
    const open = Math.atan2(-p.x, -p.z);
    const wallMat = mat(0x6e7075);
    const wall = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.9, 0), wallMat, 10);
    const pts: SceneryFootprint[] = [];
    const col = new THREE.Color();
    let n = 0;
    for (let i = 0; i < 10; i++) {
      const a = open + Math.PI * (0.38 + (i / 9) * 1.24);
      const r = 2.9 + (rng() - 0.5) * 0.3;
      const x = p.x + Math.sin(a) * r;
      const z = p.z + Math.cos(a) * r;
      if (nearNode(x, z, 1.3)) continue;
      const sy = 1.5 + rng() * 0.5;
      dummy.position.set(x, 0.9 * sy * 0.8, z);
      dummy.rotation.set(0, rng() * 6, 0);
      dummy.scale.set(1.15, sy, 1.0);
      dummy.updateMatrix();
      wall.setMatrixAt(n, dummy.matrix);
      col.setHex(rng() > 0.5 ? 0x6e7075 : 0x7a7870);
      wall.setColorAt(n, col);
      pts.push({ x, z, radius: 0.9 });
      n++;
    }
    wall.count = n;
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);
    out.scenery.push({ footprints: pts, meshes: [wall] });
    // Overhanging roof slabs rest on the wall, high above head height; they never block a route.
    const roofGeo = new THREE.DodecahedronGeometry(0.9, 0);
    for (let i = 0; i < 4; i++) {
      const a = open + Math.PI * (0.62 + (i / 3) * 0.76);
      const r = 1.9;
      const roof = new THREE.Mesh(roofGeo, wallMat);
      roof.position.set(p.x + Math.sin(a) * r, 3.0, p.z + Math.cos(a) * r);
      roof.rotation.set(0, a, 0);
      roof.scale.set(1.7, 0.55, 1.5);
      roof.castShadow = true;
      g.add(roof);
    }
  }

  // ---------- nodes ----------
  const birchTrunk = new THREE.CylinderGeometry(0.09, 0.15, 3.2, 6);
  const birchBand = new THREE.CylinderGeometry(0.135, 0.135, 0.07, 6);
  const crownGeo = new THREE.IcosahedronGeometry(0.8, 0);
  const birchMat = mat(0xe9e5d8, 0.8);
  const bandMat = mat(0x2d2a26);
  const stickMat = mat(0x6a4a30);
  const hazelGeo = new THREE.DodecahedronGeometry(0.5, 0);
  const nutGeo = new THREE.SphereGeometry(0.045, 5, 4);
  const stoneGeo = new THREE.DodecahedronGeometry(0.65, 0);
  const rockMat = mat(0x72777d, 0.92);

  for (const n of nodes) {
    const y = floorY(n.x, n.z);
    const grp = new THREE.Group();
    grp.position.set(n.x, y, n.z);
    grp.rotation.y = rng() * Math.PI * 2;
    switch (n.kind) {
      case "birch_tree": {
        const s = 0.9 + rng() * 0.3;
        const trunk = new THREE.Mesh(birchTrunk, birchMat);
        trunk.position.y = 1.6 * s;
        trunk.scale.setScalar(s);
        trunk.castShadow = true;
        grp.add(trunk);
        for (const h of [0.5, 1.1, 1.8, 2.5]) {
          const b = new THREE.Mesh(birchBand, bandMat);
          b.position.y = h * s;
          b.scale.set(1 - h * 0.08, 1, 1 - h * 0.08);
          grp.add(b);
        }
        const leaf = [0x9cb54a, 0xa9bd52, 0x8dac45][Math.floor(rng() * 3)] ?? 0x9cb54a;
        const crownMat = mat(leaf, 0.85);
        for (const [dx, dy, dz, sc] of [
          [0, 3.7, 0, 1],
          [0.5, 3.2, 0.2, 0.75],
          [-0.35, 3.0, -0.3, 0.7],
          [0.1, 4.3, -0.1, 0.6],
        ] as const) {
          const c = new THREE.Mesh(crownGeo, crownMat);
          c.position.set(dx * s, dy * s, dz * s);
          c.scale.setScalar(sc * s);
          c.castShadow = true;
          grp.add(c);
        }
        break;
      }
      case "pine_tree":
        out.pines.push({ x: n.x, y, z: n.z });
        continue;
      case "fibre_plant": {
        const blade = new THREE.ConeGeometry(0.045, 1.1, 3);
        const bm = mat(0xb4b86a);
        for (let k = 0; k < 9; k++) {
          const a = (k / 9) * Math.PI * 2;
          const b = new THREE.Mesh(blade, bm);
          const lean = 0.18 + rng() * 0.25;
          b.position.set(Math.sin(a) * 0.1, 0.5, Math.cos(a) * 0.1);
          b.rotation.set(Math.cos(a) * lean, 0, -Math.sin(a) * lean);
          b.scale.y = 0.8 + rng() * 0.5;
          grp.add(b);
          if (k % 3 === 0) {
            const tuft = new THREE.Mesh(new THREE.SphereGeometry(0.05, 5, 4), mat(0x9a7a3a));
            tuft.position.set(
              Math.sin(a) * (0.1 + lean * 0.8),
              1.0,
              Math.cos(a) * (0.1 + lean * 0.8),
            );
            grp.add(tuft);
          }
        }
        break;
      }
      case "hazel_thicket": {
        const hm = [0x6f8a3c, 0x7c9644, 0x647f38];
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + rng();
          const c = new THREE.Mesh(hazelGeo, mat(hm[k % 3] ?? 0x6f8a3c));
          c.position.set(Math.sin(a) * 0.45, 0.5 + rng() * 0.2, Math.cos(a) * 0.45);
          c.scale.set(1.1, 1.0 + rng() * 0.3, 1.1);
          c.castShadow = true;
          grp.add(c);
        }
        for (let k = 0; k < 6; k++) {
          const st = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 1.5, 4), stickMat);
          st.position.set((rng() - 0.5) * 0.7, 0.8, (rng() - 0.5) * 0.7);
          st.rotation.set((rng() - 0.5) * 0.5, 0, (rng() - 0.5) * 0.5);
          grp.add(st);
        }
        for (let k = 0; k < 7; k++) {
          const nut = new THREE.Mesh(nutGeo, mat(0x9a6b35, 0.7));
          const a = rng() * 6.28;
          nut.position.set(Math.sin(a) * 0.75, 0.35 + rng() * 0.5, Math.cos(a) * 0.75);
          grp.add(nut);
        }
        break;
      }
      case "wild_hive": {
        const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.38, 1.7, 7), mat(0x5d4631));
        stump.position.y = 0.85;
        stump.castShadow = true;
        grp.add(stump);
        const top = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.4, 5), mat(0x6b5238));
        top.position.set(0.04, 1.85, 0);
        top.rotation.z = 0.2;
        grp.add(top);
        const comb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), mat(0xc9a45a, 0.7));
        comb.position.set(0.36, 1.15, 0);
        comb.scale.set(0.8, 1.35, 0.8);
        grp.add(comb);
        const hole = new THREE.Mesh(new THREE.SphereGeometry(0.07, 5, 4), mat(0x2a2217));
        hole.position.set(0.55, 0.98, 0);
        grp.add(hole);
        for (let k = 0; k < 6; k++) {
          const bee = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.035), mat(0xe3b023));
          bee.position.set(0.5 + (rng() - 0.3) * 0.7, 0.9 + rng() * 0.6, (rng() - 0.5) * 0.7);
          grp.add(bee);
        }
        break;
      }
      case "nest_site": {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 5, 9), mat(0x7a5c35));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.09;
        ring.scale.set(1, 1, 0.7);
        grp.add(ring);
        const inner = new THREE.Mesh(
          new THREE.CylinderGeometry(0.26, 0.24, 0.07, 8),
          mat(0x9c8250),
        );
        inner.position.y = 0.06;
        grp.add(inner);
        for (let k = 0; k < 3; k++) {
          const egg = new THREE.Mesh(
            new THREE.SphereGeometry(0.075, 6, 5),
            mat(k === 1 ? 0xd9cfb8 : 0xcfd8d0, 0.6),
          );
          egg.position.set(Math.cos(k * 2.1) * 0.1, 0.14, Math.sin(k * 2.1) * 0.1);
          egg.scale.y = 1.25;
          grp.add(egg);
        }
        break;
      }
      case "bone_scatter": {
        const boneMat = mat(0xe5dcc4, 0.8);
        for (let k = 0; k < 4; k++) {
          const b = new THREE.Group();
          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 5), boneMat);
          shaft.rotation.z = Math.PI / 2;
          b.add(shaft);
          for (const sx of [-0.25, 0.25]) {
            const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 5, 4), boneMat);
            knob.position.x = sx;
            b.add(knob);
          }
          b.position.set((rng() - 0.5) * 1.1, 0.04, (rng() - 0.5) * 1.1);
          b.rotation.y = rng() * 6.28;
          grp.add(b);
        }
        for (let k = 0; k < 4; k++) {
          const rib = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.017, 4, 8, Math.PI), boneMat);
          rib.position.set(0.5 + k * 0.1, 0, 0.1);
          rib.rotation.set(0, 0.2, 0);
          grp.add(rib);
        }
        const skull = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), boneMat);
        skull.position.set(-0.4, 0.1, 0.3);
        skull.scale.set(1, 0.8, 1.3);
        grp.add(skull);
        for (const sx of [-0.05, 0.05]) {
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 4, 3), mat(0x2a251d));
          eye.position.set(-0.4 + sx, 0.13, 0.42);
          grp.add(eye);
        }
        break;
      }
      case "stone_outcrop":
      case "flint_nodule": {
        const ring = n.id.startsWith("stone_ring");
        const m = new THREE.Mesh(stoneGeo, ring ? mat(0x80838a, 0.9) : rockMat);
        if (ring) {
          // upright standing stone, slight lean
          m.position.y = 0.95;
          m.scale.set(0.95, 2.4, 0.65);
          m.rotation.set((rng() - 0.5) * 0.12, 0, (rng() - 0.5) * 0.12);
          const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), mat(0x5b7a45));
          cap.position.set(0, 1.95, 0);
          cap.scale.set(1.1, 0.4, 0.8);
          grp.add(cap);
        } else {
          const s = n.kind === "stone_outcrop" ? 0.9 + rng() * 0.5 : 0.55 + rng() * 0.25;
          m.position.y = 0.32 * s;
          m.scale.set(s * 1.2, s * 0.68, s);
          m.rotation.set(rng() * 0.5, 0, rng() * 0.5);
        }
        m.castShadow = true;
        m.receiveShadow = true;
        grp.add(m);
        break;
      }
      default:
        out.baseKindNodes.push(n);
        continue;
    }
    g.add(grp);
  }
  return out;
}
