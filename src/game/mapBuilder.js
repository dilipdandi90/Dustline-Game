import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MAP_BOXES, MAP_PROPS, MAP_SIZE, BOMB_SITES } from '../../shared/mapData.js';
import {
  createMaterialLibrary,
  createBombSiteDecal,
  createSignTexture,
  createSkyTexture,
} from './textures.js';

function createPalmTree(scale = 1) {
  const group = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6f5133, roughness: 0.95 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0x3b6e35,
    roughness: 0.78,
    side: THREE.DoubleSide,
  });

  // Curved segmented trunk
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < 7; i++) {
    const rTop = (0.28 - i * 0.025) * scale;
    const rBot = (0.31 - i * 0.025) * scale;
    const h = 0.95 * scale;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, 7), trunkMat);
    seg.position.set(cx, cy + h * 0.5, 0);
    seg.rotation.z = -0.055 * (i * 0.3 + 0.5);
    seg.castShadow = true;
    seg.receiveShadow = true;
    group.add(seg);
    cx += Math.sin(0.055 * (i * 0.3 + 0.5)) * h;
    cy += h * 0.96;
  }

  // Crown fronds
  const crown = new THREE.Group();
  crown.position.set(cx, cy, 0);
  const fronds = 9;
  for (let i = 0; i < fronds; i++) {
    const angle = (i / fronds) * Math.PI * 2;
    const fGroup = new THREE.Group();
    fGroup.rotation.y = angle;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.45 * scale, 0.06 * scale, 3.0 * scale), leafMat);
    leaf.position.set(0, 0.1 * scale, 1.45 * scale);
    leaf.rotation.x = 0.32 + (i % 2) * 0.16;
    leaf.castShadow = true;
    fGroup.add(leaf);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.24 * scale, 1.2 * scale, 4), leafMat);
    tip.rotation.x = Math.PI * 0.5 + 0.65;
    tip.position.set(0, -0.58 * scale, 3.05 * scale);
    fGroup.add(tip);
    crown.add(fGroup);
  }
  group.add(crown);
  return { group, crown };
}

function createSatelliteDish() {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.45, metalness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.5 });

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 1.1, 8), dark);
  pole.position.y = 0.55;
  g.add(pole);

  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), metal);
  dish.material.side = THREE.DoubleSide;
  dish.position.set(0, 1.35, 0.15);
  dish.rotation.x = Math.PI * 0.35;
  g.add(dish);

  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 6), dark);
  arm.position.set(0, 1.45, 0.55);
  arm.rotation.x = 1.1;
  g.add(arm);
  return g;
}

export function buildDustlineMap(scene) {
  const mats = createMaterialLibrary();
  const group = new THREE.Group();
  const animated = { crowns: [], dust: null, lights: [] };

  // Sky dome
  const skyGeo = new THREE.SphereGeometry(180, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({ map: createSkyTexture(), side: THREE.BackSide, fog: false });
  group.add(new THREE.Mesh(skyGeo, skyMat));

  // Warm desert horizon ground outside walls (eliminates void edges)
  const outerGround = new THREE.Mesh(
    new THREE.PlaneGeometry(320, 320),
    new THREE.MeshStandardMaterial({ color: 0xc6a678, roughness: 1.0 })
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.06;
  group.add(outerGround);

  // Main playable desert cobblestone floor
  const floorGeo = new THREE.PlaneGeometry(MAP_SIZE + 2, MAP_SIZE + 2);
  const floor = new THREE.Mesh(floorGeo, mats.ground);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // Distant desert dune silhouettes & background skyline towers for depth
  const duneMat = new THREE.MeshStandardMaterial({ color: 0xb9986d, roughness: 1.0 });
  const skylinePositions = [
    [-55, -55, 16, 22, 16], [58, -50, 18, 28, 18], [0, -68, 26, 20, 14],
    [-64, 24, 14, 18, 18], [62, 34, 16, 24, 16], [18, 66, 20, 17, 14], [-28, 64, 18, 21, 14],
  ];
  for (const [x, z, w, h, d] of skylinePositions) {
    const bldg = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), duneMat);
    bldg.position.set(x, h / 2, z);
    group.add(bldg);
    // Minaret/antenna silhouette detail
    const spire = new THREE.Mesh(new THREE.BoxGeometry(w * 0.18, h * 0.35, d * 0.18), duneMat);
    spire.position.set(x + w * 0.2, h + h * 0.15, z);
    group.add(spire);
  }

  // Clone-scaled textures per box so brick/stone never stretches awkwardly
  const texCache = new Map();
  function getScaledMat(materialKey, w, h, d, kind) {
    const base = mats[materialKey] || mats.sandstone;
    if (!base.map || kind === 'crate' || kind === 'door' || kind === 'barrel') {
      return base;
    }
    const rx = Math.max(1, Math.round(Math.max(w, d) / 4.2));
    const ry = Math.max(1, Math.round(h / 4.2));
    const key = `${materialKey}_${rx}_${ry}`;
    if (texCache.has(key)) return texCache.get(key);
    const cloned = base.clone();
    cloned.map = base.map.clone();
    cloned.map.needsUpdate = true;
    cloned.map.repeat.set(rx, ry);
    if (base.bumpMap) {
      cloned.bumpMap = base.bumpMap.clone();
      cloned.bumpMap.needsUpdate = true;
      cloned.bumpMap.repeat.set(rx, ry);
    }
    texCache.set(key, cloned);
    return cloned;
  }

  // Build every solid box from shared/mapData.js
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.45, metalness: 0.7 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.92 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1f3644, roughness: 0.15, metalness: 0.8 });
  const fallbackTruckMeshes = [];
  const fallbackCrateSpecs = [];

  for (const b of MAP_BOXES) {
    if (b.kind === 'barrel') {
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(b.w * 0.5, b.w * 0.5, b.h, 16),
        mats[b.material] || mats.barrelRed
      );
      barrel.position.set(b.x, b.y + b.h / 2, b.z);
      barrel.castShadow = true;
      barrel.receiveShadow = true;
      group.add(barrel);

      // Steel hoops
      for (const ry of [0.22, 0.5, 0.78]) {
        const hoop = new THREE.Mesh(new THREE.TorusGeometry(b.w * 0.505, 0.02, 6, 16), rimMat);
        hoop.rotation.x = Math.PI / 2;
        hoop.position.set(b.x, b.y + b.h * ry, b.z);
        group.add(hoop);
      }
      continue;
    }

    const mat = getScaledMat(b.material, b.w, b.h, b.d, b.kind);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), mat);
    mesh.position.set(b.x, b.y + b.h / 2, b.z);
    mesh.castShadow = b.kind !== 'platform' && b.kind !== 'step';
    mesh.receiveShadow = true;
    group.add(mesh);
    if (b.kind === 'vehicle') fallbackTruckMeshes.push(mesh);
    if (b.kind === 'crate') fallbackCrateSpecs.push({ mesh, b });

    // Extra visual polish on truck cab & wheels (replaced seamlessly once Blender truck loads)
    if (b.id === 'truck_bed') {
      for (const [wx, wz] of [[-1.25, -1.35], [1.25, -1.35], [-1.25, 1.35], [1.25, 1.35]]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.32, 14), tireMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(b.x + wx, 0.46, b.z + wz);
        wheel.castShadow = true;
        group.add(wheel);
        fallbackTruckMeshes.push(wheel);
      }
    }
    if (b.id === 'truck_cab') {
      const ws = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.55, 0.08), glassMat);
      ws.position.set(b.x, b.y + 0.58, b.z - b.d / 2 - 0.02);
      group.add(ws);
      fallbackTruckMeshes.push(ws);
      // Detailed headlights, front grille, bumper & side mirrors
      const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
      for (const hx of [-0.82, 0.82]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), headlightMat);
        hl.position.set(b.x + hx, 1.15, b.z - b.d / 2 - 0.06);
        group.add(hl);
        fallbackTruckMeshes.push(hl);
        const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.08), rimMat);
        mirror.position.set(b.x + (hx > 0 ? 1.32 : -1.32), b.y + 0.55, b.z - 0.5);
        group.add(mirror);
        fallbackTruckMeshes.push(mirror);
      }
      const grille = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 0.08), rimMat);
      grille.position.set(b.x, 1.12, b.z - b.d / 2 - 0.05);
      group.add(grille);
      fallbackTruckMeshes.push(grille);
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.24, 0.28), rimMat);
      bumper.position.set(b.x, 0.72, b.z - b.d / 2 - 0.16);
      group.add(bumper);
      fallbackTruckMeshes.push(bumper);
    }
    // Add recessed window detailing on large buildings
    if (b.kind === 'building') {
      const winCount = Math.max(1, Math.floor(b.w / 3.4));
      for (let i = 0; i < winCount; i++) {
        const offset = (i - (winCount - 1) / 2) * 2.2;
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.35, 0.14), glassMat);
        win.position.set(b.x + offset, b.y + 3.6, b.z - b.d / 2 - 0.02);
        group.add(win);
        const win2 = win.clone();
        win2.position.z = b.z + b.d / 2 + 0.02;
        group.add(win2);
      }
    }
  }

  // Add non-colliding decorative props
  for (const p of MAP_PROPS) {
    if (p.type === 'palm') {
      const { group: palm, crown } = createPalmTree(p.scale || 1);
      palm.position.set(p.x, p.y, p.z);
      group.add(palm);
      animated.crowns.push({ crown, phase: Math.random() * Math.PI * 2 });
    } else if (p.type === 'dish') {
      const dish = createSatelliteDish();
      dish.position.set(p.x, p.y, p.z);
      dish.rotation.y = p.yaw || 0;
      group.add(dish);
    } else if (p.type === 'awning') {
      const mat = new THREE.MeshStandardMaterial({
        color: p.color,
        roughness: 0.85,
        side: THREE.DoubleSide,
      });
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.08, p.d), mat);
      const sign = p.dir === 'east' ? 1 : -1;
      cloth.position.set(p.x + sign * (p.w * 0.5 + 0.9), p.y, p.z);
      cloth.rotation.z = -sign * 0.24;
      cloth.castShadow = true;
      group.add(cloth);
    } else if (p.type === 'banner') {
      const tex = createBombSiteDecal(p.label);
      const decal = new THREE.Mesh(
        new THREE.PlaneGeometry(5.6, 5.6),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.82, depthWrite: false })
      );
      decal.rotation.x = -Math.PI / 2;
      decal.position.set(p.x, p.y, p.z);
      group.add(decal);
    } else if (p.type === 'sign') {
      const tex = createSignTexture(p.text);
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.95, 0.14),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 })
      );
      sign.position.set(p.x, p.y, p.z);
      sign.rotation.y = p.yaw || 0;
      group.add(sign);
    } else if (p.type === 'tunnelLight') {
      const fixture = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.16, 0.35),
        new THREE.MeshBasicMaterial({ color: 0xffe4ad })
      );
      fixture.position.set(p.x, p.y, p.z);
      group.add(fixture);
      const pt = new THREE.PointLight(0xffd08a, 14, 16, 1.5);
      pt.position.set(p.x, p.y - 0.3, p.z);
      group.add(pt);
      animated.lights.push({ light: pt, base: 14, phase: Math.random() * 10 });
    }
  }

  // Overhead utility power cables across Mid & Long A (subtle architectural realism)
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.65 });
  const wireSpans = [
    [new THREE.Vector3(-9.5, 5.5, 5), new THREE.Vector3(9.5, 5.5, 7)],
    [new THREE.Vector3(-9.5, 5.3, -12), new THREE.Vector3(9.5, 5.3, -10)],
    [new THREE.Vector3(9.5, 5.2, 8), new THREE.Vector3(20.8, 5.9, 8)],
    [new THREE.Vector3(-17.6, 4.6, 1), new THREE.Vector3(-9.5, 5.2, 1)],
  ];
  for (const [a, b] of wireSpans) {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      p.y -= Math.sin(t * Math.PI) * 0.75;
      pts.push(p);
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
  }

  // ========= EXTRA REAL-WORLD DETAILING =========
  const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x4b4741, roughness: 0.96, metalness: 0.02 });
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xe6c88a, transparent: true, opacity: 0.55 });
  const acMat = new THREE.MeshStandardMaterial({ color: 0xc8c6c0, roughness: 0.58, metalness: 0.35 });
  const fanMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.6, metalness: 0.5 });
  const potMat = new THREE.MeshStandardMaterial({ color: 0xa45a3d, roughness: 0.85 });
  const solarMat = new THREE.MeshStandardMaterial({ color: 0x163150, roughness: 0.2, metalness: 0.78 });
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.5, metalness: 0.65 });
  const bollardBandMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const hazardMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.62 });
  const ridgeMat = new THREE.MeshStandardMaterial({ color: 0xa9855a, roughness: 1.0 });

  // Mid corridor asphalt street + dashed lane markings + crosswalk
  const midRoad = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 46), asphaltMat);
  midRoad.rotation.x = -Math.PI / 2;
  midRoad.position.set(0, 0.015, 0);
  midRoad.receiveShadow = true;
  group.add(midRoad);
  for (let z = -19; z <= 19; z += 4.2) {
    if (Math.abs(z + 2.5) < 2.2) continue;
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 2.0), stripeMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(0, 0.022, z);
    group.add(dash);
  }
  // Crosswalk stripes near CT/Mid entry
  for (let x = -2.6; x <= 2.6; x += 1.04) {
    const cw = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 2.2), stripeMat);
    cw.rotation.x = -Math.PI / 2;
    cw.position.set(x, 0.022, -20.5);
    group.add(cw);
  }

  // Painted yellow tactical border curbs on raised Site A & B ramps
  for (const [rx, rz, rw, rd] of [[23.0, -10.8, 12.2, 0.28], [-23.0, -10.8, 12.2, 0.28]]) {
    const curb = new THREE.Mesh(new THREE.PlaneGeometry(rw, rd), hazardMat);
    curb.rotation.x = -Math.PI / 2;
    curb.position.set(rx, 0.415, rz);
    group.add(curb);
  }

  // Rooftop AC units with fan grills & solar panels
  const acSpots = [
    [19.2, 6.05, 6.2], [22.4, 6.05, 10.0], [32.2, 6.65, -30.5],
    [-32.0, 6.85, -31.2], [32.4, 6.25, 30.2], [-32.2, 6.25, 30.4],
  ];
  for (const [x, y, z] of acSpots) {
    const ac = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.78, 0.85), acMat);
    ac.position.set(x, y + 0.39, z);
    ac.castShadow = true;
    group.add(ac);
    const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12), fanMat);
    fan.rotation.x = Math.PI / 2;
    fan.position.set(x, y + 0.42, z - 0.43);
    group.add(fan);
  }
  const solarSpots = [
    [20.8, 6.08, 10.4], [-33.2, 6.88, -34.2], [33.0, 6.28, 33.4],
  ];
  for (const [x, y, z] of solarSpots) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.06, 1.4), solarMat);
    panel.position.set(x, y + 0.28, z);
    panel.rotation.x = 0.28;
    group.add(panel);
  }

  // Terracotta clay pots near corners & planters
  const potSpots = [
    [8.1, 0, 15.2], [-8.1, 0, 15.2], [17.1, 0, 4.2], [-16.2, 0, 18.2],
    [13.4, 0, -29.2], [-13.4, 0, -29.2], [15.5, 0, 27.2], [-15.5, 0, 27.2],
  ];
  for (const [x, y, z] of potSpots) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.72, 10), potMat);
    pot.position.set(x, y + 0.36, z);
    pot.castShadow = true;
    group.add(pot);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.045, 6, 12), potMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(x, y + 0.72, z);
    group.add(rim);
  }

  // Steel street bollards flanking Mid doors & ramps (decorative, non-blocking edges)
  const bollardSpots = [
    [-3.6, -4.2], [3.6, -4.2], [-3.6, -0.8], [3.6, -0.8],
    [20.2, -9.4], [25.8, -9.4], [-20.2, -9.4], [-25.8, -9.4],
  ];
  for (const [x, z] of bollardSpots) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.85, 8), bollardMat);
    post.position.set(x, 0.425, z);
    post.castShadow = true;
    group.add(post);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.116, 0.116, 0.12, 8), bollardBandMat);
    band.position.set(x, 0.68, z);
    group.add(band);
  }

  // Distant desert mountain ridge silhouettes circling horizon
  for (let i = 0; i < 14; i++) {
    const ang = (i / 14) * Math.PI * 2;
    const dist = 92 + (i % 3) * 14;
    const h = 18 + (i % 4) * 9;
    const r = 20 + (i % 3) * 8;
    const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), ridgeMat);
    peak.position.set(Math.cos(ang) * dist, h * 0.42, Math.sin(ang) * dist);
    peak.rotation.y = ang * 1.7;
    group.add(peak);
  }

  // Stacked spare tires beside Long A truck & B Tunnels
  const tireStackSpots = [
    [27.6, 0, 13.0, 2],
    [-29.8, 0, 16.5, 3],
    [18.2, 0.4, -22.2, 2],
  ];
  for (const [x, y, z, count] of tireStackSpots) {
    for (let t = 0; t < count; t++) {
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.13, 8, 16), tireMat);
      tire.rotation.x = Math.PI / 2;
      tire.position.set(x + (t % 2) * 0.06, y + 0.13 + t * 0.24, z);
      tire.castShadow = true;
      group.add(tire);
    }
  }

  // Wooden cargo pallets tucked near Site A & Site B
  const palletMat = new THREE.MeshStandardMaterial({ color: 0x8b6239, roughness: 0.9 });
  const palletSpots = [
    [21.2, 0.4, -12.6, 0.2],
    [-25.4, 0.4, -19.8, -0.35],
    [28.5, 0, 1.5, 0.08],
  ];
  for (const [x, y, z, yaw] of palletSpots) {
    const pallet = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 1.15), palletMat);
    pallet.position.set(x, y + 0.06, z);
    pallet.rotation.y = yaw;
    pallet.receiveShadow = true;
    group.add(pallet);
  }

  // Sandstone rubble & broken masonry clusters at wall bases
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0xb0926a, roughness: 0.98 });
  const rubbleClusters = [
    [8.0, 19.2], [-8.2, -16.5], [16.5, 22.8], [-16.2, -25.0],
    [35.4, -14.0], [-35.2, 18.0], [11.2, -33.5], [-11.5, 32.0],
  ];
  for (const [x, z] of rubbleClusters) {
    for (let r = 0; r < 5; r++) {
      const sz = 0.18 + (r % 3) * 0.12;
      const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(sz, 0), rubbleMat);
      chunk.position.set(
        x + Math.cos(r * 1.4) * 0.65,
        sz * 0.55,
        z + Math.sin(r * 1.4) * 0.65
      );
      chunk.rotation.set(r * 0.7, r * 1.1, 0.3);
      chunk.receiveShadow = true;
      group.add(chunk);
    }
  }

  // Colorful cloth pennant flags strung overhead across Mid street
  const flagColors = [0xdc2626, 0xf59e0b, 0x0284c7, 0x16a34a, 0xeab308];
  const flagCount = 11;
  for (let i = 0; i < flagCount; i++) {
    const t = (i + 0.5) / flagCount;
    const fx = -8.5 + t * 17.0;
    const fy = 5.42 - Math.sin(t * Math.PI) * 0.72;
    const fz = 5.0 + t * 2.0;
    const flag = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.58, 3),
      new THREE.MeshStandardMaterial({ color: flagColors[i % flagColors.length], roughness: 0.9, side: THREE.DoubleSide })
    );
    flag.rotation.x = Math.PI;
    flag.position.set(fx, fy - 0.28, fz);
    group.add(flag);
  }

  // Upgrade map props with real Blender 5.3 beveled PBR .glb models
  const mapLoader = new GLTFLoader();
  mapLoader.load('/models/tactical_truck.glb', (gltf) => {
    const truck = gltf.scene;
    truck.position.set(29.8, 0, 11.1);
    truck.rotation.y = 0; // Blender +Y cab exports directly to Three.js -Z (North) matching colliders
    truck.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.material) obj.material.envMapIntensity = 1.25;
      }
    });
    for (const fm of fallbackTruckMeshes) fm.visible = false;
    group.add(truck);
  }, undefined, () => {});

  mapLoader.load('/models/wooden_crate.glb', (gltf) => {
    const template = gltf.scene;
    template.traverse((obj) => {
      if (obj.isMesh) {
        // Only the main crate core casts shadows — trims 300+ tiny trim shadow casters!
        obj.castShadow = obj.name === 'core';
        obj.receiveShadow = obj.name === 'core';
        if (obj.material) obj.material.envMapIntensity = 0.9;
      }
    });
    for (const { mesh, b } of fallbackCrateSpecs) {
      const crate = template.clone(true);
      crate.position.set(b.x, b.y, b.z);
      crate.scale.set(b.w, b.h, b.d);
      mesh.visible = false;
      group.add(crate);
    }
  }, undefined, () => {});

  // Architectural stone corbel brackets under Mid arches
  const corbelSpots = [
    [9.5, 3.85, -6.9], [9.5, 3.85, 1.2],
    [-9.5, 3.85, -6.9], [-9.5, 3.85, 1.2],
  ];
  for (const [x, y, z] of corbelSpots) {
    const corbel = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.48, 0.58), mats.trim);
    corbel.position.set(x, y, z);
    group.add(corbel);
  }

  // Subtle floating sunlit desert dust motes
  const dustCount = 220;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 68;
    dustPos[i * 3 + 1] = 0.6 + Math.random() * 6.5;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 68;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xfde6bd,
    size: 0.14,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  group.add(dust);
  animated.dust = dust;

  // Bomb site subtle glowing beacons (helps new players immediately read A/B!)
  for (const site of Object.values(BOMB_SITES)) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(site.radius - 0.18, site.radius, 36),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(site.x, site.y + 0.03, site.z);
    group.add(ring);
  }

  // Lighting rig: golden afternoon sun + cool Mediterranean sky bounce
  const hemi = new THREE.HemisphereLight(0xcbe2f7, 0x9b7c54, 0.92);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
  sun.position.set(42, 62, 28);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 165;
  const d = 48;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // Gentle cool fill light from opposite side for readable silhouettes in shadow
  const fill = new THREE.DirectionalLight(0x9bc1e6, 0.48);
  fill.position.set(-36, 28, -30);
  scene.add(fill);

  // Warm atmospheric fog
  scene.fog = new THREE.FogExp2(0xd9c2a0, 0.0082);

  scene.add(group);

  return {
    group,
    sun,
    update(dt, time) {
      for (const c of animated.crowns) {
        c.crown.rotation.z = Math.sin(time * 0.9 + c.phase) * 0.04;
      }
      if (animated.dust) {
        animated.dust.position.x = Math.sin(time * 0.14) * 1.4;
        animated.dust.position.y = Math.sin(time * 0.25) * 0.22;
      }
      for (const l of animated.lights) {
        l.light.intensity = l.base + Math.sin(time * 3.1 + l.phase) * 0.8;
      }
    },
  };
}
