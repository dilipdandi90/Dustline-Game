import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { getGroundHeightAt } from '../../shared/mapData.js';
import { WEAPONS } from '../../shared/weapons.js';
import { GAME_MODES } from '../../shared/protocol.js';
import { createHand, handQuaternion } from './handModel.js';
import { createC4Model } from './c4Model.js';

/* ------------------------------------------------------------------------------------------
 * Operator character
 *
 * The Blender operator (.glb) is exported as rigid parts grouped under a few pivots. At load
 * time those parts are re-parented onto a proper joint hierarchy:
 *
 *   body ── hips ─┬─ thighL ── shinL ── footL
 *                 ├─ thighR ── shinR ── footR
 *                 └─ spine ── chest ─┬─ neck (head, helmet, face)
 *                                    ├─ aim ── gunHolder ── gun
 *                                    ├─ upperArmL ── forearmL ── handL (fingers)
 *                                    └─ upperArmR ── forearmR ── handR (fingers)
 *
 * Legs and arms are solved with two-bone IK every frame: feet are placed by a gait cycle and
 * ground probes, hands are pinned to grip points on the weapon (or the C4, or the ground).
 * ---------------------------------------------------------------------------------------- */

const operatorCache = new Map();
const operatorPending = new Map();
const opLoader = new GLTFLoader();

function loadOperatorGlb(team, cb) {
  const url = team === 'ct' ? '/models/operator_ct.glb' : '/models/operator_t.glb';
  if (operatorCache.has(team)) {
    cb(operatorCache.get(team).clone(true));
    return;
  }
  if (operatorPending.has(team)) {
    operatorPending.get(team).push(cb);
    return;
  }
  operatorPending.set(team, [cb]);
  opLoader.load(
    url,
    (gltf) => {
      operatorCache.set(team, gltf.scene);
      const list = operatorPending.get(team) || [];
      operatorPending.delete(team);
      for (const fn of list) fn(gltf.scene.clone(true));
    },
    undefined,
    () => {
      operatorPending.delete(team);
    }
  );
}

// ---- Skeleton dimensions (metres, body space: +X right, +Y up, -Z forward) ----
const LEG_X = 0.102;
const HIP_JOINT_Y = 0.9;
const KNEE_Y = 0.46;
const ANKLE_Y = 0.1;
const THIGH = HIP_JOINT_Y - KNEE_Y;
const SHIN = KNEE_Y - ANKLE_Y;
const HIPS_Y = 0.95;
const SPINE_Y = 1.03;
const CHEST_Y = 1.2;
const NECK_Y = 1.46;
const AIM_Y = 1.36;
const SHOULDER_X = 0.198;
const SHOULDER_Y = 1.388;
const UPPER_ARM = 0.285;
const FOREARM = 0.262;
const STAND_DROP = 0.03;
const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => clamp(v, 0, 1);
const smooth = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(Math.PI * ((t - a) / (b - a))));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---- Scratch objects (never allocate per frame) ----
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qBody = new THREE.Quaternion();
const _qChest = new THREE.Quaternion();
const _qGun = new THREE.Quaternion();
const _e1 = new THREE.Euler(0, 0, 0, 'YXZ');
const _m1 = new THREE.Matrix4();

// ---- Two-bone IK in world space ----
// Bones extend along their local -Y axis. The bend plane contains the pole direction.
const _ikD = new THREE.Vector3();
const _ikN = new THREE.Vector3();
const _ikU = new THREE.Vector3();
const _ikK = new THREE.Vector3();
const _ikT = new THREE.Vector3();
const _ikY = new THREE.Vector3();
const _ikZ = new THREE.Vector3();
const _ikM = new THREE.Matrix4();
const _ikQu = new THREE.Quaternion();
const _ikQl = new THREE.Quaternion();
const _ikQp = new THREE.Quaternion();

function solveTwoBone(upper, lower, rootW, targetW, poleW, L1, L2) {
  _ikD.subVectors(targetW, rootW);
  let d = _ikD.length();
  if (d < 1e-5) {
    _ikD.set(0, -1, 0);
    d = 1e-5;
  } else {
    _ikD.divideScalar(d);
  }
  d = clamp(d, Math.abs(L1 - L2) + 0.01, L1 + L2 - 0.0015);
  _ikN.crossVectors(_ikD, poleW);
  if (_ikN.lengthSq() < 1e-8) _ikN.set(1, 0, 0);
  _ikN.normalize();
  _ikU.crossVectors(_ikN, _ikD).normalize();
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _ikK.copy(rootW).addScaledVector(_ikD, a).addScaledVector(_ikU, h);
  _ikT.copy(rootW).addScaledVector(_ikD, d);

  _ikY.subVectors(rootW, _ikK).normalize();
  _ikZ.crossVectors(_ikN, _ikY).normalize();
  _ikM.makeBasis(_ikN, _ikY, _ikZ);
  _ikQu.setFromRotationMatrix(_ikM);

  _ikY.subVectors(_ikK, _ikT).normalize();
  _ikZ.crossVectors(_ikN, _ikY).normalize();
  _ikM.makeBasis(_ikN, _ikY, _ikZ);
  _ikQl.setFromRotationMatrix(_ikM);

  upper.parent.getWorldQuaternion(_ikQp);
  upper.quaternion.copy(_ikQp.invert().multiply(_ikQu));
  lower.quaternion.copy(_ikQu).invert().multiply(_ikQl);
  return _ikQl;
}

/* ------------------------------------------------------------------------------------------
 * Third-person weapons. Gun frame: origin at the top of the pistol grip, barrel along -Z.
 * Each template records where the hands go and which parts move.
 * ---------------------------------------------------------------------------------------- */
let GUN_MATS = null;
function gunMats() {
  if (GUN_MATS) return GUN_MATS;
  GUN_MATS = {
    blued: new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.36, metalness: 0.82 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.52, metalness: 0.55 }),
    polymer: new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.74, metalness: 0.08 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.28, metalness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x7a4322, roughness: 0.6, metalness: 0.04 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x4b2b17, roughness: 0.68, metalness: 0.04 }),
    olive: new THREE.MeshStandardMaterial({ color: 0x4d5c3c, roughness: 0.68, metalness: 0.1 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.06, metalness: 0.95, emissive: 0x0b2440, emissiveIntensity: 0.35 }),
    red: new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
    shell: new THREE.MeshStandardMaterial({ color: 0xb3261e, roughness: 0.5 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc9a13b, roughness: 0.3, metalness: 0.9 }),
    blade: new THREE.MeshStandardMaterial({ color: 0xc8d0d8, roughness: 0.18, metalness: 0.95 }),
    grenade: new THREE.MeshStandardMaterial({ color: 0x4a5a3a, roughness: 0.55, metalness: 0.25 }),
  };
  return GUN_MATS;
}

function rb(w, h, d, r = 0.004) {
  return new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w * 0.49, h * 0.49, d * 0.49));
}
function cz(r1, r2, len, seg = 10) {
  const g = new THREE.CylinderGeometry(r1, r2, len, seg);
  g.rotateX(Math.PI / 2);
  return g;
}
function part(parent, geom, mat, x, y, z, rx = 0, ry = 0, rz = 0, name) {
  const m = new THREE.Mesh(geom, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  if (name) m.name = name;
  parent.add(m);
  return m;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function buildGunTemplate(id) {
  const M = gunMats();
  const g = new THREE.Group();
  const spec = { hold: 'rifle', reload: 'mag', grip: V(0, -0.055, 0.032), fore: V(0, -0.02, -0.3), muzzle: V(0, 0.02, -0.7), magWell: V(0, -0.025, -0.11), bolt: V(0.034, 0.03, -0.08), boltSide: 1 };

  if (id === 'ak47') {
    part(g, rb(0.05, 0.068, 0.3), M.blued, 0, 0.012, -0.08);
    part(g, rb(0.046, 0.026, 0.27, 0.01), M.blued, 0, 0.05, -0.075);
    part(g, rb(0.03, 0.02, 0.05), M.dark, 0, 0.066, -0.245);
    part(g, cz(0.013, 0.013, 0.2), M.wood, 0, 0.054, -0.33);
    part(g, rb(0.056, 0.05, 0.2, 0.008), M.wood, 0, 0.002, -0.33);
    part(g, cz(0.0115, 0.0115, 0.3), M.dark, 0, 0.02, -0.56);
    part(g, rb(0.016, 0.05, 0.022), M.dark, 0, 0.042, -0.665);
    part(g, cz(0.016, 0.016, 0.045), M.dark, 0, 0.02, -0.725);
    part(g, cz(0.0035, 0.0035, 0.3), M.steel, 0, -0.008, -0.52);
    part(g, rb(0.04, 0.074, 0.27, 0.008), M.wood, 0, -0.022, 0.2, 0.12);
    part(g, rb(0.045, 0.086, 0.014), M.dark, 0, -0.04, 0.334, 0.12);
    part(g, rb(0.032, 0.095, 0.042, 0.008), M.woodDark, 0, -0.056, 0.03, -0.28);
    part(g, rb(0.008, 0.006, 0.072), M.dark, 0, -0.033, -0.035);
    part(g, rb(0.005, 0.026, 0.006), M.steel, 0, -0.022, -0.02, 0.3);
    part(g, rb(0.03, 0.016, 0.018), M.steel, 0.034, 0.03, -0.08, 0, 0, 0, 'Bolt');
    part(g, rb(0.004, 0.014, 0.062), M.steel, 0.027, 0.02, -0.025);
    const mag = new THREE.Group();
    mag.name = 'Mag';
    mag.position.set(0, -0.022, -0.115);
    part(mag, rb(0.03, 0.09, 0.062, 0.006), M.dark, 0, -0.045, 0, 0.12);
    part(mag, rb(0.03, 0.09, 0.058, 0.006), M.dark, 0, -0.125, 0.026, 0.36);
    g.add(mag);
    Object.assign(spec, { muzzle: V(0, 0.02, -0.75), fore: V(0, -0.005, -0.33) });
  } else if (id === 'm4a1') {
    part(g, rb(0.048, 0.05, 0.24), M.polymer, 0, 0.03, -0.075);
    part(g, rb(0.045, 0.046, 0.2), M.polymer, 0, -0.012, -0.045);
    part(g, rb(0.024, 0.012, 0.42, 0.002), M.dark, 0, 0.062, -0.19);
    part(g, rb(0.056, 0.056, 0.24, 0.008), M.dark, 0, 0.022, -0.33);
    part(g, cz(0.01, 0.01, 0.12), M.dark, 0, 0.025, -0.5);
    part(g, cz(0.019, 0.019, 0.2), M.polymer, 0, 0.025, -0.62);
    part(g, rb(0.03, 0.016, 0.05), M.dark, 0, 0.076, -0.12);
    part(g, cz(0.017, 0.017, 0.052), M.dark, 0, 0.098, -0.12);
    part(g, cz(0.013, 0.013, 0.004), M.lens, 0, 0.098, -0.147);
    part(g, cz(0.014, 0.014, 0.17), M.dark, 0, 0.014, 0.1);
    part(g, rb(0.042, 0.072, 0.12, 0.01), M.polymer, 0, -0.004, 0.2);
    part(g, rb(0.03, 0.09, 0.042, 0.008), M.polymer, 0, -0.055, 0.025, -0.3);
    part(g, rb(0.008, 0.006, 0.07), M.dark, 0, -0.035, -0.035);
    part(g, rb(0.005, 0.026, 0.006), M.steel, 0, -0.024, -0.02, 0.3);
    part(g, cz(0.013, 0.013, 0.08), M.dark, 0.042, 0.02, -0.35);
    part(g, rb(0.02, 0.012, 0.02), M.dark, 0, 0.052, 0.045, 0, 0, 0, 'Bolt');
    part(g, rb(0.006, 0.02, 0.03), M.steel, 0.026, 0.03, -0.03);
    const mag = new THREE.Group();
    mag.name = 'Mag';
    mag.position.set(0, -0.032, -0.1);
    part(mag, rb(0.028, 0.15, 0.058, 0.006), M.dark, 0, -0.072, 0.012, 0.13);
    g.add(mag);
    Object.assign(spec, { muzzle: V(0, 0.025, -0.73), fore: V(0, 0.01, -0.33), magWell: V(0, -0.032, -0.1), bolt: V(-0.03, 0.02, -0.06), boltSide: -1 });
  } else if (id === 'mp5') {
    part(g, rb(0.05, 0.07, 0.26), M.polymer, 0, 0.01, -0.08);
    part(g, rb(0.052, 0.05, 0.15, 0.008), M.dark, 0, 0.0, -0.28);
    part(g, cz(0.02, 0.02, 0.22), M.dark, 0, 0.012, -0.46);
    part(g, rb(0.04, 0.05, 0.16), M.polymer, 0, 0.0, 0.12);
    part(g, rb(0.032, 0.09, 0.04, 0.008), M.polymer, 0, -0.055, 0.02, -0.25);
    part(g, rb(0.03, 0.03, 0.05), M.dark, 0, 0.058, -0.05);
    part(g, rb(0.012, 0.018, 0.018), M.steel, -0.028, 0.03, -0.3, 0, 0, 0, 'Bolt');
    const mag = new THREE.Group();
    mag.name = 'Mag';
    mag.position.set(0, -0.025, -0.15);
    part(mag, rb(0.026, 0.14, 0.04, 0.005), M.dark, 0, -0.07, 0.02, 0.26);
    g.add(mag);
    Object.assign(spec, { muzzle: V(0, 0.012, -0.58), fore: V(0, -0.005, -0.27), magWell: V(0, -0.025, -0.15), bolt: V(-0.028, 0.03, -0.3), boltSide: -1 });
  } else if (id === 'shotgun') {
    part(g, rb(0.058, 0.075, 0.26), M.blued, 0, 0.008, -0.07);
    part(g, rb(0.046, 0.072, 0.28, 0.01), M.wood, 0, -0.022, 0.19, 0.1);
    part(g, rb(0.05, 0.082, 0.016), M.dark, 0, -0.04, 0.335, 0.1);
    part(g, cz(0.016, 0.016, 0.52), M.blued, 0, 0.03, -0.46);
    part(g, cz(0.014, 0.014, 0.42), M.dark, 0, -0.008, -0.41);
    part(g, rb(0.052, 0.05, 0.2, 0.01), M.wood, 0, -0.012, -0.34, 0, 0, 0, 'Pump');
    part(g, rb(0.034, 0.09, 0.044, 0.008), M.wood, 0, -0.056, 0.03, -0.28);
    part(g, rb(0.008, 0.006, 0.068), M.dark, 0, -0.03, -0.035);
    part(g, rb(0.006, 0.006, 0.006), M.brass, 0, 0.05, -0.72);
    part(g, rb(0.01, 0.02, 0.05), M.steel, 0.03, 0.012, -0.08);
    Object.assign(spec, { reload: 'shells', muzzle: V(0, 0.03, -0.73), fore: V(0, -0.012, -0.34), magWell: V(0, -0.04, -0.06), bolt: null });
  } else if (id === 'awp') {
    part(g, rb(0.06, 0.075, 0.5, 0.01), M.olive, 0, -0.01, -0.12);
    part(g, rb(0.05, 0.09, 0.24, 0.012), M.olive, 0, -0.02, 0.24);
    part(g, rb(0.044, 0.024, 0.13), M.dark, 0, 0.034, 0.22);
    part(g, rb(0.05, 0.09, 0.016), M.dark, 0, -0.022, 0.365);
    part(g, cz(0.013, 0.016, 0.58), M.dark, 0, 0.022, -0.6);
    part(g, rb(0.036, 0.036, 0.08, 0.006), M.dark, 0, 0.022, -0.92);
    part(g, cz(0.026, 0.022, 0.3), M.dark, 0, 0.082, -0.16);
    part(g, cz(0.032, 0.032, 0.06), M.dark, 0, 0.082, -0.33);
    part(g, cz(0.025, 0.025, 0.006), M.lens, 0, 0.082, -0.362);
    part(g, rb(0.036, 0.034, 0.04), M.dark, 0, 0.05, -0.08);
    part(g, rb(0.036, 0.034, 0.04), M.dark, 0, 0.05, -0.24);
    part(g, rb(0.032, 0.09, 0.044, 0.008), M.olive, 0, -0.06, 0.04, -0.2);
    part(g, cz(0.007, 0.007, 0.05), M.steel, 0.042, 0.03, -0.02, 0, 0, 0, 'Bolt');
    const mag = new THREE.Group();
    mag.name = 'Mag';
    mag.position.set(0, -0.045, -0.1);
    part(mag, rb(0.034, 0.06, 0.07, 0.006), M.dark, 0, -0.03, 0);
    g.add(mag);
    Object.assign(spec, { muzzle: V(0, 0.022, -0.96), fore: V(0, -0.02, -0.36), magWell: V(0, -0.045, -0.1), bolt: V(0.05, 0.03, -0.02), boltSide: 1 });
  } else if (id === 'deagle') {
    part(g, rb(0.032, 0.036, 0.24, 0.006), M.steel, 0, 0.034, -0.08, 0, 0, 0, 'Slide');
    part(g, rb(0.03, 0.03, 0.2, 0.005), M.dark, 0, 0.004, -0.07);
    part(g, rb(0.032, 0.1, 0.05, 0.01), M.polymer, 0, -0.045, 0.02, -0.22);
    part(g, rb(0.008, 0.006, 0.05), M.dark, 0, -0.016, -0.045);
    part(g, rb(0.006, 0.014, 0.008), M.dark, 0, 0.058, -0.19);
    part(g, rb(0.022, 0.01, 0.008), M.dark, 0, 0.056, 0.03);
    const mag = new THREE.Group();
    mag.name = 'Mag';
    mag.position.set(0, -0.02, 0.022);
    part(mag, rb(0.024, 0.09, 0.036, 0.004), M.dark, 0, -0.06, 0.012, -0.22);
    g.add(mag);
    Object.assign(spec, { hold: 'pistol', reload: 'pistol', grip: V(0, -0.045, 0.024), fore: V(0, -0.045, 0.024), muzzle: V(0, 0.034, -0.21), magWell: V(0, -0.1, 0.04), bolt: V(0, 0.04, 0.0), boltSide: 0 });
  } else if (id === 'knife') {
    part(g, rb(0.026, 0.03, 0.12, 0.008), M.polymer, 0, 0, 0.01);
    part(g, rb(0.05, 0.012, 0.012), M.dark, 0, 0, -0.055);
    const blade = new THREE.Shape();
    blade.moveTo(0, -0.014);
    blade.lineTo(0.17, -0.012);
    blade.quadraticCurveTo(0.2, 0.0, 0.19, 0.016);
    blade.lineTo(0, 0.016);
    blade.closePath();
    const bg = new THREE.ExtrudeGeometry(blade, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.0015, bevelSegments: 1 });
    bg.translate(0, 0, -0.002);
    bg.rotateY(Math.PI / 2);
    part(g, bg, M.blade, 0, 0, -0.06);
    Object.assign(spec, { hold: 'knife', reload: null, grip: V(0, 0, 0.012), fore: null, muzzle: V(0, 0, -0.25), magWell: null, bolt: null });
  } else if (id === 'hegrenade') {
    const body = part(g, new THREE.SphereGeometry(0.036, 14, 10), M.grenade, 0, 0, 0);
    body.scale.set(1, 1.22, 1);
    for (const ry of [-0.018, 0.0, 0.018]) {
      part(g, new THREE.TorusGeometry(0.035, 0.0035, 5, 14), M.dark, 0, ry, 0, Math.PI / 2);
    }
    part(g, cz(0.012, 0.012, 0.022), M.steel, 0, 0.05, 0, Math.PI / 2);
    part(g, rb(0.01, 0.07, 0.016, 0.003), M.steel, 0.026, 0.02, 0, 0, 0, -0.18);
    part(g, new THREE.TorusGeometry(0.012, 0.0022, 5, 12), M.steel, -0.02, 0.058, 0);
    Object.assign(spec, { hold: 'grenade', reload: null, grip: V(0, 0, 0), fore: null, muzzle: V(0, 0, -0.05), magWell: null, bolt: null });
  }

  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });
  return { group: g, spec };
}

const gunTemplates = new Map();
const KNOWN_GUNS = ['ak47', 'm4a1', 'mp5', 'shotgun', 'awp', 'deagle', 'knife', 'hegrenade'];
function instantiateGun(id) {
  const key = KNOWN_GUNS.includes(id) ? id : 'ak47';
  let t = gunTemplates.get(key);
  if (!t) {
    t = buildGunTemplate(key);
    t.keys = reloadKeys(t.spec);
    gunTemplates.set(key, t);
  }
  const group = t.group.clone(true);
  return {
    id: key,
    group,
    spec: t.spec,
    keys: t.keys,
    mag: group.getObjectByName('Mag') || null,
    pump: group.getObjectByName('Pump') || null,
    bolt: group.getObjectByName('Bolt') || null,
    slide: group.getObjectByName('Slide') || null,
  };
}

// Hold poses: where the gun sits relative to the chest "aim" pivot.
const HOLDS = {
  rifle: { pos: V(0.11, 0.028, -0.215), rot: V(0, 0, 0), poleR: V(0.8, -0.55, 0.3), poleL: V(-0.55, -0.8, 0.15) },
  pistol: { pos: V(0.05, 0.01, -0.44), rot: V(0, 0.04, 0), poleR: V(0.55, -0.85, 0.15), poleL: V(-0.55, -0.85, 0.15) },
  knife: { pos: V(0.2, -0.17, -0.3), rot: V(0.35, 0, 0), poleR: V(0.7, -0.7, 0.2), poleL: V(-0.4, -0.9, 0.3) },
  grenade: { pos: V(0.17, -0.02, -0.25), rot: V(0, 0, 0), poleR: V(0.7, -0.7, 0.2), poleL: V(-0.6, -0.8, 0.1) },
};

// Hand orientations (finger direction, palm normal) and palm contact offsets in gun space.
const POSE = {
  gripR: { fd: V(0, -0.48, -0.88), pn: V(-1, 0, 0), r: 0.022, curl: [0.5, 1.25, 1.3, 1.35, 0.95] },
  foreL: { fd: V(1, 0.3, -0.18), pn: V(0.22, 1, 0), r: 0.034, curl: [0.85, 0.92, 1.0, 1.05, 0.65] },
  supportL: { fd: V(0.35, -0.5, -0.8), pn: V(1, 0.3, 0), r: 0.03, curl: [1.05, 1.12, 1.2, 1.25, 0.35] },
  magL: { fd: V(0.15, -1, -0.15), pn: V(1, 0.1, 0), r: 0.022, curl: [1.0, 1.05, 1.1, 1.1, 0.8] },
  palmUpL: { fd: V(0.3, 0.2, -1), pn: V(0, 1, 0), r: 0.02, curl: [0.7, 0.75, 0.8, 0.8, 0.6] },
  boltL: { fd: V(0, -0.3, -1), pn: V(1, 0, 0), r: 0.015, curl: [0.9, 0.95, 1.0, 1.0, 0.7] },
  boltLeftL: { fd: V(0, -0.3, -1), pn: V(1, 0, 0), r: 0.012, curl: [0.3, 0.9, 1.0, 1.0, 0.6] },
  slideL: { fd: V(1, -0.2, 0), pn: V(0, -1, 0), r: 0.02, curl: [1.0, 1.05, 1.1, 1.1, 0.9] },
  pouchL: { fd: V(0, -1, 0.1), pn: V(0, 0, 1), r: 0.03, curl: [0.9, 0.95, 1.0, 1.0, 0.7] },
  freeL: { fd: V(0.05, -1, -0.1), pn: V(1, 0, 0.1), r: 0, curl: [0.3, 0.35, 0.42, 0.5, 0.3] },
  knifeR: { fd: V(0, -1, -0.25), pn: V(-1, 0, 0), r: 0.016, curl: [1.15, 1.2, 1.25, 1.3, 1.0] },
  nadeR: { fd: V(0, -0.4, -0.9), pn: V(-0.6, 0, -0.6), r: 0.03, curl: [0.85, 0.9, 0.95, 1.0, 0.9] },
  guardL: { fd: V(0.2, 0.6, -0.8), pn: V(0.8, 0, -0.4), r: 0, curl: [0.25, 0.3, 0.35, 0.4, 0.25] },
  boltR: { fd: V(0, -0.6, -0.8), pn: V(-0.6, -0.8, 0), r: 0.012, curl: [0.9, 1.0, 1.1, 1.1, 0.9] },
};

// Reload choreography for the support hand. space: gun | chest. t: 0..1 of the reload.
function reloadKeys(spec) {
  const mw = spec.magWell;
  if (spec.reload === 'mag') {
    const b = spec.bolt || spec.fore;
    const side = spec.boltSide || 1;
    const boltPose = side > 0 ? 'boltL' : 'boltLeftL';
    const bOff = side > 0 ? V(0.03, 0.012, -0.01) : V(-0.012, 0.0, 0.0);
    return [
      { t: 0.0, s: 'gun', p: spec.fore, pose: 'foreL' },
      { t: 0.1, s: 'gun', p: V(mw.x - 0.034, mw.y - 0.06, mw.z + 0.01), pose: 'magL' },
      { t: 0.19, s: 'gun', p: V(mw.x - 0.045, mw.y - 0.18, mw.z + 0.03), pose: 'magL' },
      { t: 0.3, s: 'chest', p: V(-0.16, -0.42, -0.24), pose: 'pouchL' },
      { t: 0.42, s: 'chest', p: V(-0.075, -0.2, -0.17), pose: 'pouchL' },
      { t: 0.47, s: 'chest', p: V(-0.075, -0.17, -0.2), pose: 'pouchL' },
      { t: 0.6, s: 'gun', p: V(mw.x - 0.045, mw.y - 0.17, mw.z + 0.03), pose: 'magL' },
      { t: 0.67, s: 'gun', p: V(mw.x - 0.034, mw.y - 0.06, mw.z + 0.01), pose: 'magL' },
      { t: 0.72, s: 'gun', p: V(mw.x - 0.034, mw.y - 0.05, mw.z + 0.01), pose: 'magL' },
      { t: 0.8, s: 'gun', p: V(b.x + bOff.x, b.y + bOff.y, b.z + bOff.z), pose: boltPose },
      { t: 0.86, s: 'gun', p: V(b.x + bOff.x, b.y + bOff.y, b.z + bOff.z + (side > 0 ? 0.075 : 0.0)), pose: boltPose },
      { t: 0.97, s: 'gun', p: spec.fore, pose: 'foreL' },
      { t: 1.0, s: 'gun', p: spec.fore, pose: 'foreL' },
    ];
  }
  if (spec.reload === 'pistol') {
    return [
      { t: 0.0, s: 'gun', p: spec.grip, pose: 'supportL' },
      { t: 0.12, s: 'chest', p: V(-0.12, -0.3, -0.32), pose: 'freeL' },
      { t: 0.32, s: 'chest', p: V(-0.17, -0.27, -0.1), pose: 'pouchL' },
      { t: 0.4, s: 'chest', p: V(-0.17, -0.26, -0.12), pose: 'pouchL' },
      { t: 0.55, s: 'gun', p: V(0, mw.y - 0.07, mw.z + 0.01), pose: 'palmUpL' },
      { t: 0.62, s: 'gun', p: V(0, mw.y - 0.035, mw.z + 0.0), pose: 'palmUpL' },
      { t: 0.72, s: 'gun', p: V(0, 0.07, -0.02), pose: 'slideL' },
      { t: 0.8, s: 'gun', p: V(0, 0.07, 0.04), pose: 'slideL' },
      { t: 0.93, s: 'gun', p: spec.grip, pose: 'supportL' },
      { t: 1.0, s: 'gun', p: spec.grip, pose: 'supportL' },
    ];
  }
  if (spec.reload === 'shells') {
    const keys = [{ t: 0.0, s: 'gun', p: spec.fore, pose: 'foreL' }];
    const port = V(0.0, mw.y - 0.03, mw.z);
    for (let i = 0; i < 4; i++) {
      const t0 = 0.08 + i * 0.19;
      keys.push({ t: t0, s: 'chest', p: V(-0.17, -0.27, -0.06), pose: 'pouchL' });
      keys.push({ t: t0 + 0.05, s: 'chest', p: V(-0.17, -0.26, -0.08), pose: 'pouchL' });
      keys.push({ t: t0 + 0.12, s: 'gun', p: V(port.x - 0.01, port.y - 0.04, port.z + 0.02), pose: 'palmUpL' });
      keys.push({ t: t0 + 0.155, s: 'gun', p: V(port.x - 0.01, port.y - 0.012, port.z - 0.01), pose: 'palmUpL' });
    }
    keys.push({ t: 0.9, s: 'gun', p: spec.fore, pose: 'foreL' });
    keys.push({ t: 0.95, s: 'gun', p: V(spec.fore.x, spec.fore.y, spec.fore.z + 0.08), pose: 'foreL' });
    keys.push({ t: 1.0, s: 'gun', p: spec.fore, pose: 'foreL' });
    return keys;
  }
  return null;
}

// Is a fresh magazine in the support hand at reload time t? Is the gun's own mag present?
function reloadMagState(spec, t) {
  if (spec.reload === 'mag') return { inHand: (t > 0.1 && t < 0.29) || (t > 0.43 && t < 0.69), inGun: t < 0.11 || t > 0.68 };
  if (spec.reload === 'pistol') return { inHand: t > 0.34 && t < 0.61, inGun: t < 0.08 || t > 0.6 };
  if (spec.reload === 'shells') {
    let inHand = false;
    for (let i = 0; i < 4; i++) {
      const t0 = 0.08 + i * 0.19;
      if (t > t0 + 0.04 && t < t0 + 0.15) inHand = true;
    }
    return { inHand, inGun: true };
  }
  return { inHand: false, inGun: true };
}

// C4 keypad typing order (indices into the 3x4 key grid)
const KEY_SEQUENCE = [6, 2, 4, 4, 5, 9, 7];

// Static hand poses used while planting, defusing and dying
const C4_HOLD_L = { fd: V(0.25, -1, -0.15), pn: V(1, 0, 0), r: 0.02, curl: [0.75, 0.8, 0.85, 0.9, 0.5] };
const C4_HOLD_R = { fd: V(-0.25, -1, -0.15), pn: V(-1, 0, 0), r: 0.02, curl: [0.75, 0.8, 0.85, 0.9, 0.5] };
const C4_TYPE_R = { fd: V(0, -0.5, -0.86), pn: V(0, -1, 0.15), r: 0, curl: [0.04, 1.3, 1.35, 1.4, 0.95] };
const DEFUSE_L = { fd: V(0.3, -0.6, -0.75), pn: V(0.2, -1, 0), r: 0, curl: [0.7, 0.75, 0.8, 0.85, 0.6] };
const DEFUSE_R = { fd: V(-0.3, -0.7, -0.7), pn: V(-0.3, -1, 0.1), r: 0, curl: [0.35, 1.0, 1.1, 1.15, 0.6] };
const LIMP_L = { fd: V(0, -1, 0), pn: V(1, 0, 0), r: 0, curl: [0.25, 0.3, 0.35, 0.4, 0.2] };
const LIMP_R = { fd: V(0, -1, 0), pn: V(-1, 0, 0), r: 0, curl: [0.25, 0.3, 0.35, 0.4, 0.2] };
const C4_GRAB_L = V(-0.16, 0.035, 0.01);
const C4_GRAB_R = V(0.16, 0.035, 0.01);

/* ------------------------------------------------------------------------------------------ */

export function createOperatorModel(team = 'ct', displayName = 'Operator') {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const isCT = team === 'ct';

  // Placeholder materials until the Blender model streams in
  const mats = {
    shirt: new THREE.MeshStandardMaterial({ color: isCT ? 0x2a3b4c : 0x6b6049, roughness: 0.85 }),
    pants: new THREE.MeshStandardMaterial({ color: isCT ? 0x222d3a : 0x524837, roughness: 0.9 }),
    gear: new THREE.MeshStandardMaterial({ color: isCT ? 0x161d24 : 0x3a3225, roughness: 0.65, metalness: 0.25 }),
    vest: new THREE.MeshStandardMaterial({ color: isCT ? 0x161d24 : 0x30291d, roughness: 0.76 }),
    skin: new THREE.MeshStandardMaterial({ color: isCT ? 0xd8b18e : 0xc6966e, roughness: 0.6 }),
    glove: new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.8 }),
    boot: new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.7 }),
    accent: new THREE.MeshStandardMaterial({ color: isCT ? 0x38bdf8 : 0xd97706, roughness: 0.45, emissive: isCT ? 0x38bdf8 : 0xd97706, emissiveIntensity: 0.18 }),
  };
  const hurtMats = new Set([mats.shirt]);

  const shadowBlob = new THREE.Mesh(
    new THREE.CircleGeometry(0.46, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })
  );
  shadowBlob.rotation.x = -Math.PI / 2;
  shadowBlob.position.y = 0.02;
  root.add(shadowBlob);

  // ---- Joint hierarchy (rest pose: no rotations, positions relative to parent) ----
  const joint = (name, parent, x, y, z) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(x, y, z);
    g.rotation.order = 'YXZ';
    parent.add(g);
    return g;
  };
  const hips = joint('rig_hips', body, 0, HIPS_Y, 0);
  const thighL = joint('rig_thighL', hips, -LEG_X, HIP_JOINT_Y - HIPS_Y, 0);
  const shinL = joint('rig_shinL', thighL, 0, -THIGH, 0);
  const footL = joint('rig_footL', shinL, 0, -SHIN, 0);
  const thighR = joint('rig_thighR', hips, LEG_X, HIP_JOINT_Y - HIPS_Y, 0);
  const shinR = joint('rig_shinR', thighR, 0, -THIGH, 0);
  const footR = joint('rig_footR', shinR, 0, -SHIN, 0);
  const spine = joint('rig_spine', hips, 0, SPINE_Y - HIPS_Y, 0);
  const chest = joint('rig_chest', spine, 0, CHEST_Y - SPINE_Y, 0);
  const neck = joint('rig_neck', chest, 0, NECK_Y - CHEST_Y, 0);
  const aim = joint('rig_aim', chest, 0, AIM_Y - CHEST_Y, -0.02);
  const gunHolder = joint('rig_gun', aim, 0, 0, 0);

  // Rest-pose positions in body space, used to re-home the Blender parts onto the joints
  const restWorld = new Map([
    [hips, V(0, HIPS_Y, 0)],
    [thighL, V(-LEG_X, HIP_JOINT_Y, 0)],
    [shinL, V(-LEG_X, KNEE_Y, 0)],
    [footL, V(-LEG_X, ANKLE_Y, 0)],
    [thighR, V(LEG_X, HIP_JOINT_Y, 0)],
    [shinR, V(LEG_X, KNEE_Y, 0)],
    [footR, V(LEG_X, ANKLE_Y, 0)],
    [spine, V(0, SPINE_Y, 0)],
    [chest, V(0, CHEST_Y, 0)],
    [neck, V(0, NECK_Y, 0)],
  ]);

  // ---- Placeholder body (capsules) shown until the .glb is ready ----
  const placeholders = [];
  const ph = (parent, geom, mat, x, y, z) => {
    const m = new THREE.Mesh(geom, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    placeholders.push(m);
    return m;
  };
  ph(hips, rb(0.36, 0.16, 0.24, 0.05), mats.pants, 0, -0.02, 0);
  ph(spine, new THREE.CapsuleGeometry(0.16, 0.12, 4, 12), mats.shirt, 0, 0.06, 0);
  ph(chest, rb(0.42, 0.34, 0.3, 0.06), mats.vest, 0, 0.06, 0);
  ph(neck, new THREE.SphereGeometry(0.11, 14, 10), mats.skin, 0, 0.16, 0);
  for (const [th, sh, ft] of [[thighL, shinL, footL], [thighR, shinR, footR]]) {
    ph(th, new THREE.CapsuleGeometry(0.085, THIGH - 0.12, 4, 10), mats.pants, 0, -THIGH / 2, 0);
    ph(sh, new THREE.CapsuleGeometry(0.068, SHIN - 0.1, 4, 10), mats.pants, 0, -SHIN / 2, 0);
    ph(ft, rb(0.11, 0.1, 0.26, 0.03), mats.boot, 0, -0.05, -0.05);
  }

  // ---- Arms (built here so they can be fully articulated) ----
  const buildArm = (side) => {
    const s = side === 'R' ? 1 : -1;
    const upper = joint(`rig_upperArm${side}`, chest, s * SHOULDER_X, SHOULDER_Y - CHEST_Y, 0.0);
    const rest = upper.position.clone();
    const meshes = { shirt: [], skin: [], gear: [], vest: [], accent: [] };
    const add = (parent, geom, kind, x, y, z, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geom, mats[kind]);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      parent.add(m);
      meshes[kind].push(m);
      return m;
    };
    const deltoid = add(upper, new THREE.SphereGeometry(0.06, 14, 10), 'shirt', 0, -0.025, 0, 1.05, 1.15, 1);
    deltoid.castShadow = true;
    const ua = add(upper, new THREE.CapsuleGeometry(0.05, UPPER_ARM - 0.06, 4, 12), 'shirt', 0, -UPPER_ARM / 2, 0, 1, 1, 0.92);
    ua.castShadow = true;
    add(upper, rb(0.014, 0.075, 0.06, 0.004), 'vest', s * 0.05, -0.12, 0);
    add(upper, rb(0.006, 0.04, 0.042, 0.002), 'accent', s * 0.058, -0.115, 0);
    const fore = joint(`rig_forearm${side}`, upper, 0, -UPPER_ARM, 0);
    add(fore, rb(0.072, 0.06, 0.03, 0.01), 'gear', 0, -0.01, -0.042);
    const sleeved = isCT;
    const fa = add(fore, new THREE.CapsuleGeometry(0.043, FOREARM - 0.07, 4, 12), sleeved ? 'shirt' : 'skin', 0, -FOREARM / 2 - 0.005, 0, 1, 1, 0.86);
    fa.castShadow = true;
    if (!sleeved) {
      // Rolled-up sleeve cuff
      add(fore, new THREE.TorusGeometry(0.046, 0.014, 6, 14), 'shirt', 0, -0.035, 0, 1, 1, 0.9).rotation.x = Math.PI / 2;
    }
    if (side === 'L') {
      const band = add(fore, new THREE.CylinderGeometry(0.041, 0.041, 0.02, 12), 'gear', 0, -FOREARM + 0.04, 0, 1, 1, 0.88);
      band.castShadow = false;
    }
    const hand = createHand({ side: side === 'R' ? 'right' : 'left', gloveMat: mats.glove, padMat: mats.gear });
    hand.root.position.y = -FOREARM;
    fore.add(hand.root);
    for (const m of meshes.shirt) hurtMats.add(m.material);
    return { side, s, upper, fore, hand, rest, meshes };
  };
  const armL = buildArm('L');
  const armR = buildArm('R');

  // ---- Weapon ----
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffc766, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), flashMat);
  flash.scale.set(1, 1, 2.2);
  let gun = null;
  let handMag = null;
  let currentWeapon = isCT ? 'm4a1' : 'ak47';
  let pendingWeapon = null;

  function mountGun(id) {
    if (gun) gunHolder.remove(gun.group);
    if (handMag) {
      handMag.parent?.remove(handMag);
      handMag = null;
    }
    gun = instantiateGun(id);
    gunHolder.add(gun.group);
    gun.group.add(flash);
    flash.position.copy(gun.spec.muzzle);
    flash.position.z -= 0.06;
    // Spare magazine / shell the support hand carries during reloads
    if (gun.spec.reload === 'shells') {
      handMag = new THREE.Mesh(cz(0.0095, 0.0095, 0.062, 8), gunMats().shell);
      handMag.rotation.set(0, Math.PI / 2, 0);
      handMag.position.set(0, -0.06, -0.022);
    } else if (gun.mag) {
      handMag = gun.mag.clone(true);
      handMag.rotation.set(0, Math.PI / 2, 0);
      handMag.position.set(0, 0.0, -0.032);
    }
    if (handMag) {
      handMag.visible = false;
      armL.hand.root.add(handMag);
    }
  }
  mountGun(currentWeapon);

  // ---- C4: carried on the back, and a second one held while planting ----
  const backC4 = createC4Model();
  backC4.group.scale.setScalar(0.85);
  backC4.group.rotation.set(Math.PI / 2, 0, 0);
  backC4.group.position.set(0, 0.06, 0.205);
  backC4.group.visible = false;
  chest.add(backC4.group);
  const heldC4 = createC4Model();
  heldC4.group.visible = false;
  body.add(heldC4.group);

  // ---- Teammate name tag ----
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 256;
  labelCanvas.height = 64;
  const lCtx = labelCanvas.getContext('2d');
  const drawLabel = (text, hp = 100, friendly = true) => {
    lCtx.clearRect(0, 0, 256, 64);
    lCtx.font = '700 26px Inter, system-ui, sans-serif';
    lCtx.textAlign = 'center';
    lCtx.fillStyle = friendly ? '#9fd6f5' : '#f87171';
    lCtx.strokeStyle = 'rgba(0,0,0,0.8)';
    lCtx.lineWidth = 5;
    lCtx.strokeText(text, 128, 28);
    lCtx.fillText(text, 128, 28);
    if (friendly) {
      lCtx.fillStyle = 'rgba(0,0,0,0.55)';
      lCtx.fillRect(64, 38, 128, 8);
      lCtx.fillStyle = hp > 45 ? '#8fd18f' : '#e06060';
      lCtx.fillRect(66, 40, Math.round(124 * Math.max(0, hp / 100)), 4);
    }
  };
  drawLabel(displayName, 100, true);
  const labelTex = new THREE.CanvasTexture(labelCanvas);
  const labelSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false }));
  labelSprite.scale.set(1.12, 0.28, 1);
  labelSprite.position.set(0, 2.08, 0);
  root.add(labelSprite);
  let lastLabelKey = '';

  // ---- Swap in the Blender operator once loaded ----
  let disposed = false;
  loadOperatorGlb(team, (sceneRoot) => {
    if (disposed) return;
    sceneRoot.updateMatrixWorld(true);
    const byName = (n) => sceneRoot.getObjectByName(n);
    const torsoPivot = byName('TorsoPivot');
    const headPivot = byName('HeadPivot');
    const armsPivot = byName('ArmsPivot');
    const legL = byName('LegLeft');
    const legR = byName('LegRight');
    if (!torsoPivot || !headPivot || !legL || !legR) {
      // Unknown layout: keep the placeholder rig rather than breaking
      return;
    }

    // One material instance per source material, so hit flashes tint every shirt panel
    const matClones = new Map();
    const cloneMat = (m) => {
      if (!m) return m;
      let c = matClones.get(m.uuid);
      if (!c) {
        c = m.clone();
        c.envMapIntensity = 1.1;
        matClones.set(m.uuid, c);
      }
      return c;
    };
    const named = {};
    sceneRoot.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material = cloneMat(o.material);
        const n = o.material.name || '';
        for (const key of ['ShirtCamo', 'PantsCamo', 'Vest', 'Gear', 'Skin', 'Glove', 'Boot', 'TeamPatch']) {
          if (n.startsWith(key) && !named[key]) named[key] = o.material;
        }
      }
    });

    const reparent = (obj, target) => {
      // obj's matrix is in sceneRoot space; joints are untransformed at rest, so subtract the joint origin
      const rest = restWorld.get(target);
      _m1.copy(obj.matrixWorld);
      _m1.premultiply(new THREE.Matrix4().makeTranslation(-rest.x, -rest.y, -rest.z));
      obj.parent?.remove(obj);
      _m1.decompose(obj.position, obj.quaternion, obj.scale);
      target.add(obj);
    };
    const kids = (p) => [...p.children];

    for (const m of placeholders) m.parent?.remove(m);
    placeholders.length = 0;

    for (const [leg, th, sh, ft] of [[legL, thighL, shinL, footL], [legR, thighR, shinR, footR]]) {
      for (const c of kids(leg)) {
        const n = c.name || '';
        if (/^Boot/.test(n)) reparent(c, ft);
        else if (/^(Knee|Shin)/.test(n)) reparent(c, sh);
        else reparent(c, th);
      }
    }
    for (const c of kids(headPivot)) reparent(c, neck);
    for (const c of kids(torsoPivot)) {
      if (c === headPivot || c === armsPivot) continue;
      const n = c.name || '';
      if (/^(Pelvis|Belt|BeltBuckle|HipPouch|IFAKPouch|GrenadePouch)/.test(n)) reparent(c, hips);
      else if (/^Waist/.test(n)) reparent(c, spine);
      else reparent(c, chest);
    }

    const all = [hips, spine, chest, neck, thighL, shinL, footL, thighR, shinR, footR];
    for (const j of all) {
      j.traverse((o) => {
        if (!o.isMesh) return;
        const n = o.name || '';
        o.castShadow = /Chest|Waist|Thigh|Shin|Helmet|HeadSkull|HeadWrap|VestFront|VestBack|Backpack|BootSole/.test(n);
        o.receiveShadow = false;
      });
    }

    // Dress the procedural arms in the operator's own fabrics
    if (named.ShirtCamo) mats.shirt = named.ShirtCamo;
    if (named.Skin) mats.skin = named.Skin;
    if (named.Gear) mats.gear = named.Gear;
    if (named.Vest) mats.vest = named.Vest;
    if (named.Glove) mats.glove = named.Glove;
    if (named.TeamPatch) mats.accent = named.TeamPatch;
    for (const arm of [armL, armR]) {
      for (const kind of Object.keys(arm.meshes)) for (const m of arm.meshes[kind]) m.material = mats[kind];
      arm.hand.setMaterials(mats.glove, mats.gear);
    }
    hurtMats.clear();
    hurtMats.add(mats.shirt);
    if (named.PantsCamo) hurtMats.add(named.PantsCamo);
  });

  /* ---------------------------------- Animation state ---------------------------------- */
  let phase = Math.random() * TAU;
  let locoBlend = 0;
  let runBlend = 0;
  let crouchBlend = 0;
  let airBlend = 0;
  let actionBlend = 0;
  let defuseBlend = 0;
  let smoothFwd = 0;
  let smoothStrafe = 0;
  let prevX = null;
  let prevZ = null;
  let prevY = null;
  let prevYaw = null;
  let vySmooth = 0;
  let wasAir = false;
  let landDip = 0;
  let legYawExtra = 0;
  let shuffleT = -1;
  let shuffleFrom = 0;
  let moveYaw = 0;
  let idleTime = Math.random() * 10;
  let lookYaw = 0;
  let lookTarget = 0;
  let lookTimer = 1 + Math.random() * 2;
  const gOff = { L: 0, R: 0 };
  const prevS = { L: 0, R: 0 };
  let fireKick = 0;
  let sinceShot = 10;
  let shotsSinceReload = 0;
  let triggerPull = 0;
  let flashTimer = 0;
  let hurtTimer = 0;
  let flinchX = 0;
  let flinchZ = 0;
  let flinchVX = 0;
  let flinchVZ = 0;
  let reloadT = -1;
  let reloadDur = 2;
  let prevReloadFlag = false;
  let switchT = -1;
  let actionType = null;
  let actionTime = 0;
  let lastKeyIdx = -1;
  let deathT = -1;
  let deathVariant = 0;
  let deathSide = 1;
  let droppedGun = null;
  let highDetail = true;

  function beginReload() {
    if (!gun || !gun.spec.reload) return;
    reloadDur = Math.max(0.8, WEAPONS[currentWeapon]?.reloadTime || 2);
    reloadT = 0;
    shotsSinceReload = 0;
  }

  function dropGun() {
    if (droppedGun || !gun) return;
    root.updateMatrixWorld(true);
    root.attach(gunHolder);
    droppedGun = {
      vx: (Math.random() - 0.5) * 1.2,
      vy: 0.6 + Math.random() * 0.8,
      vz: (Math.random() - 0.5) * 1.2,
      spin: (Math.random() - 0.5) * 6,
      settleZ: Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2,
      rest: false,
    };
    flashMat.opacity = 0;
  }

  function recoverGun() {
    if (!droppedGun) return;
    aim.add(gunHolder);
    gunHolder.position.set(0, 0, 0);
    gunHolder.quaternion.identity();
    droppedGun = null;
  }

  // ---- Target helpers ----
  const tgt = {
    L: { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), curl: [0.4, 0.4, 0.4, 0.4, 0.4], pole: new THREE.Vector3() },
    R: { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), curl: [0.4, 0.4, 0.4, 0.4, 0.4], pole: new THREE.Vector3() },
  };
  const alt = {
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    curl: [0, 0, 0, 0, 0],
  };
  const footLT = new THREE.Vector3();
  const footRT = new THREE.Vector3();
  const poleLegL = new THREE.Vector3();
  const poleLegR = new THREE.Vector3();
  const pTmp = new THREE.Vector3();
  const cqTmp = new THREE.Quaternion();

  // Place a hand: palm point P with pose orientation, in a given frame (matrixWorld + world quat)
  function handTarget(out, P, pose, frameMatrix, frameQuat, fdOverride = null) {
    const fd = fdOverride || pose.fd;
    handQuaternion(fd, pose.pn, _q1);
    out.quat.copy(frameQuat).multiply(_q1);
    // wrist = palm point - palm normal * contact - finger dir * palm length (all in frame space)
    _v1.copy(pose.pn).normalize().multiplyScalar(-pose.r);
    _v2.copy(fd).normalize().multiplyScalar(-0.05);
    _v3.copy(P).add(_v1).add(_v2).applyMatrix4(frameMatrix);
    out.pos.copy(_v3);
    for (let i = 0; i < 5; i++) out.curl[i] = pose.curl[i];
  }

  function blendInto(dst, src, t) {
    dst.pos.lerp(src.pos, t);
    dst.quat.slerp(src.quat, t);
    for (let i = 0; i < 5; i++) dst.curl[i] = lerp(dst.curl[i], src.curl[i], t);
  }

  function solveArm(arm, t) {
    // Let the shoulder protract a few cm when the hand is at full reach
    arm.upper.position.copy(arm.rest);
    _v1.copy(arm.rest);
    chest.localToWorld(_v1);
    const reach = _v1.distanceTo(t.pos);
    const maxReach = UPPER_ARM + FOREARM - 0.01;
    if (reach > maxReach) {
      _v2.copy(t.pos);
      chest.worldToLocal(_v2);
      _v2.sub(arm.rest).normalize().multiplyScalar(Math.min(0.06, reach - maxReach));
      arm.upper.position.add(_v2);
      _v1.copy(arm.upper.position);
      chest.localToWorld(_v1);
    }
    const qLower = solveTwoBone(arm.upper, arm.fore, _v1, t.pos, t.pole, UPPER_ARM, FOREARM);
    arm.hand.root.quaternion.copy(qLower).invert().multiply(t.quat);
    if (highDetail) arm.hand.setCurl(t.curl[0], t.curl[1], t.curl[2], t.curl[3], t.curl[4]);
  }

  function solveLeg(thigh, shin, foot, targetBody, footYaw, footPitch, poleBody) {
    _v1.copy(targetBody);
    body.localToWorld(_v1);
    _v2.copy(thigh.position);
    hips.localToWorld(_v2);
    _v3.copy(poleBody).applyQuaternion(_qBody);
    const qLower = solveTwoBone(thigh, shin, _v2, _v1, _v3, THIGH, SHIN);
    _e1.set(footPitch, footYaw, 0, 'YXZ');
    _q2.setFromEuler(_e1);
    _q1.copy(_qBody).multiply(_q2);
    foot.quaternion.copy(qLower).invert().multiply(_q1);
  }

  /* ------------------------------------- Public API ------------------------------------- */
  return {
    root,
    body,
    labelSprite,
    setTeamLabel(name, hp, show, friendly) {
      labelSprite.visible = !!show;
      if (show) {
        const key = `${name}_${Math.round(hp / 5) * 5}_${friendly ? 1 : 0}`;
        if (key !== lastLabelKey) {
          lastLabelKey = key;
          drawLabel(name, hp, friendly);
          labelTex.needsUpdate = true;
        }
      }
    },
    setWeapon(wId) {
      if (!wId || wId === currentWeapon || wId === pendingWeapon) return;
      if (deathT >= 0) {
        currentWeapon = wId;
        return;
      }
      // Lower the current weapon, swap at the bottom of the motion, raise the new one
      pendingWeapon = wId;
      switchT = 0;
      reloadT = -1;
    },
    triggerFlash() {
      flashTimer = 0.06;
      flashMat.opacity = 0.95;
      flash.scale.set(0.8 + Math.random() * 0.6, 0.8 + Math.random() * 0.6, 1.6 + Math.random() * 1.2);
      flash.rotation.z = Math.random() * Math.PI;
      fireKick = 1;
      sinceShot = 0;
      triggerPull = 1;
      shotsSinceReload++;
      if (reloadT >= 0) reloadT = -1;
    },
    triggerHurt() {
      hurtTimer = 0.14;
      for (const m of hurtMats) {
        if (m.emissive) {
          m.emissive.setHex(0xff3333);
          m.emissiveIntensity = 0.5;
        }
      }
      flinchVX += (Math.random() < 0.5 ? -1 : 1) * (2.5 + Math.random() * 2);
      flinchVZ += (Math.random() - 0.5) * 4;
    },
    triggerReload() {
      beginReload();
    },
    update(dt, state) {
      const {
        moving,
        crouch,
        alive,
        pitch = 0,
        x = root.position.x,
        y = root.position.y,
        z = root.position.z,
        yaw = root.rotation.y,
        onStep,
        onKeyBeep,
        action = null,
        hasBomb = false,
        reloading = false,
        viewerDist = 0,
      } = state;
      dt = Math.min(dt, 0.05);
      highDetail = viewerDist < 28;
      armL.hand.setDetail(highDetail);
      armR.hand.setDetail(highDetail);

      // ---- Timers & one-shot effects ----
      if (flashTimer > 0) {
        flashTimer -= dt;
        if (flashTimer <= 0) flashMat.opacity = 0;
      }
      if (hurtTimer > 0) {
        hurtTimer -= dt;
        if (hurtTimer <= 0) {
          for (const m of hurtMats) {
            if (m.emissive) {
              m.emissive.setHex(0x000000);
              m.emissiveIntensity = 0;
            }
          }
        }
      }
      // Critically-damped spring for hit flinches
      flinchVX += (-flinchX * 160 - flinchVX * 18) * dt;
      flinchVZ += (-flinchZ * 160 - flinchVZ * 18) * dt;
      flinchX += flinchVX * dt;
      flinchZ += flinchVZ * dt;
      fireKick *= Math.exp(-dt * 14);
      triggerPull *= Math.exp(-dt * 16);
      sinceShot += dt;
      idleTime += dt;

      // Remote players flag reloads; bots get a cosmetic reload after emptying a good part of the mag
      if (reloading && !prevReloadFlag) beginReload();
      prevReloadFlag = reloading;
      const magSize = WEAPONS[currentWeapon]?.magSize || 30;
      if (!reloading && reloadT < 0 && gun?.spec.reload && sinceShot > 1.1 && shotsSinceReload >= Math.max(3, magSize * 0.55)) beginReload();
      if (reloadT >= 0) {
        reloadT += dt / reloadDur;
        if (reloadT >= 1) reloadT = -1;
      }

      // ---- Weapon switch timeline ----
      let lowerAmt = 0;
      if (switchT >= 0) {
        const before = switchT;
        switchT += dt / 0.55;
        if (before < 0.42 && switchT >= 0.42 && pendingWeapon) {
          currentWeapon = pendingWeapon;
          pendingWeapon = null;
          if (!droppedGun) mountGun(currentWeapon);
        }
        lowerAmt = switchT < 0.42 ? smooth(switchT / 0.42) : 1 - smooth((switchT - 0.42) / 0.58);
        if (switchT >= 1) switchT = -1;
      }

      // ---- Death ----
      if (!alive) {
        if (deathT < 0) {
          deathT = 0;
          deathVariant = Math.floor(Math.random() * 3);
          deathSide = Math.random() < 0.5 ? -1 : 1;
          dropGun();
          reloadT = -1;
          actionType = null;
          heldC4.group.visible = false;
        }
        deathT += dt;
        labelSprite.visible = false;
      } else if (deathT >= 0) {
        deathT = -1;
        body.rotation.set(0, 0, 0);
        body.position.set(0, 0, 0);
        recoverGun();
        if (pendingWeapon) {
          currentWeapon = pendingWeapon;
          pendingWeapon = null;
        }
        mountGun(currentWeapon);
        prevX = null;
      }
      const dead = deathT >= 0;

      // ---- Velocity in the body frame ----
      let rawFwd = 0;
      let rawStrafe = 0;
      let vy = 0;
      if (prevX !== null && dt > 0.0005) {
        const vx = (x - prevX) / dt;
        const vz = (z - prevZ) / dt;
        vy = (y - prevY) / dt;
        if (Math.hypot(vx, vz) < 25) {
          const sinY = Math.sin(yaw);
          const cosY = Math.cos(yaw);
          rawFwd = -sinY * vx - cosY * vz;
          rawStrafe = cosY * vx - sinY * vz;
        }
      }
      prevX = x;
      prevZ = z;
      prevY = y;
      if (dead) {
        rawFwd = 0;
        rawStrafe = 0;
      }
      smoothFwd = damp(smoothFwd, rawFwd, 10, dt);
      smoothStrafe = damp(smoothStrafe, rawStrafe, 10, dt);
      vySmooth = damp(vySmooth, Math.abs(vy) < 30 ? vy : 0, 12, dt);
      const speed = Math.hypot(smoothFwd, smoothStrafe);

      // ---- Contextual action (plant / defuse) ----
      const act = alive ? action : null;
      if (act !== actionType) {
        actionType = act;
        actionTime = 0;
        lastKeyIdx = -1;
        if (act) reloadT = -1;
        if (act === 'plant') heldC4.setDisplay('');
      }
      if (actionType) actionTime += dt;
      actionBlend = damp(actionBlend, actionType ? 1 : 0, actionType ? 6 : 7, dt);
      defuseBlend = damp(defuseBlend, actionType === 'defuse' ? 1 : 0, 6, dt);

      // ---- Airborne detection (jump / fall) ----
      let ground = y;
      let airborne = false;
      if (!dead && viewerDist < 60) {
        ground = getGroundHeightAt(x, z, y + 0.4);
        airborne = y - ground > 0.14 && Math.abs(vySmooth) > 0.6;
      }
      if (wasAir && !airborne && vySmooth < -2.5) landDip = Math.min(0.13, -vySmooth * 0.016);
      wasAir = airborne;
      landDip *= Math.exp(-dt * 9);
      airBlend = damp(airBlend, airborne ? 1 : 0, airborne ? 10 : 16, dt);

      // ---- Locomotion blends ----
      const isMoving = !dead && !actionType && (moving || speed > 0.45) && speed > 0.2;
      locoBlend = damp(locoBlend, isMoving ? 1 : 0, isMoving ? 7 : 9, dt);
      runBlend = damp(runBlend, clamp01((speed - 2.6) / 2.8), 6, dt);
      crouchBlend = damp(crouchBlend, crouch && !dead ? 1 : 0, 12, dt);

      // Leg yaw: feet turn toward travel direction; when standing, feet keep their world facing
      // until the upper body twists too far, then the operator shuffles to re-square.
      const dirX = speed > 0.05 ? smoothStrafe / speed : 0;
      const dirZ = speed > 0.05 ? -smoothFwd / speed : -1;
      let targetMoveYaw = Math.atan2(-dirX, -dirZ);
      if (Math.abs(targetMoveYaw) > Math.PI / 2) targetMoveYaw = wrapAngle(targetMoveYaw - Math.sign(targetMoveYaw) * Math.PI);
      targetMoveYaw = clamp(targetMoveYaw, -0.7, 0.7);
      moveYaw = damp(moveYaw, isMoving ? targetMoveYaw : 0, 8, dt);
      if (prevYaw !== null && !dead) {
        const dYaw = wrapAngle(yaw - prevYaw);
        if (Math.abs(dYaw) < 1.5) legYawExtra -= dYaw;
      }
      prevYaw = yaw;
      if (isMoving || dead || airborne) {
        legYawExtra = damp(legYawExtra, 0, 10, dt);
        shuffleT = -1;
      } else if (shuffleT < 0 && Math.abs(legYawExtra) > (actionType ? 1.4 : 0.75)) {
        shuffleT = 0;
        shuffleFrom = legYawExtra;
      }
      let shuffleLiftL = 0;
      let shuffleLiftR = 0;
      if (shuffleT >= 0) {
        shuffleT += dt / 0.42;
        const u = clamp01(shuffleT);
        legYawExtra = shuffleFrom * (1 - smooth(u));
        const firstIsLeft = shuffleFrom > 0;
        shuffleLiftL = bump(u, firstIsLeft ? 0 : 0.35, firstIsLeft ? 0.6 : 1) * 0.07;
        shuffleLiftR = bump(u, firstIsLeft ? 0.35 : 0, firstIsLeft ? 1 : 0.6) * 0.07;
        if (shuffleT >= 1) shuffleT = -1;
      }
      legYawExtra = clamp(legYawExtra, -1.6, 1.6);
      const legYaw = moveYaw * locoBlend + legYawExtra;

      // ---- Gait cycle ----
      const duty = lerp(0.62, 0.4, runBlend);
      const period = crouchBlend > 0.5 ? 1.0 : lerp(1.04, 0.64, runBlend);
      const maxStride = lerp(1.0, 0.52, crouchBlend);
      const stride = Math.min(maxStride, speed * period * duty);
      if (locoBlend > 0.02) phase = (phase + (TAU * dt) / period) % TAU;
      const liftH = lerp(lerp(0.1, 0.19, runBlend), 0.07, crouchBlend);

      const gait = (sidePhase) => {
        const s = (((sidePhase % TAU) + TAU) % TAU) / TAU;
        let along;
        let lift = 0;
        let pitchF;
        if (s < duty) {
          const t = s / duty;
          along = stride * (0.5 - t);
          pitchF = t > 0.7 ? -((t - 0.7) / 0.3) * 0.45 : 0;
        } else {
          const t = (s - duty) / (1 - duty);
          along = stride * (-0.5 + smooth(t));
          lift = Math.sin(Math.PI * t) * liftH;
          pitchF = lerp(-0.55, 0.22, smooth(t));
        }
        return { s, along, lift, pitchF };
      };
      const gl = gait(phase);
      const gr = gait(phase + Math.PI);

      // Footsteps when a boot lands (silent when crouching or walking slowly)
      if (onStep && locoBlend > 0.35 && speed > 3.3 && crouchBlend < 0.5 && !airborne) {
        if (gl.s < prevS.L - 0.5) onStep(x, z);
        if (gr.s < prevS.R - 0.5) onStep(x, z);
      }
      prevS.L = gl.s;
      prevS.R = gr.s;

      // ---- Foot targets in body space ----
      const cosL = Math.cos(legYaw);
      const sinL = Math.sin(legYaw);
      const rot = (vx, vz, out) => out.set(vx * cosL + vz * sinL, 0, -vx * sinL + vz * cosL);
      const stanceL = crouchBlend > 0 ? [lerp(-0.112, -0.135, crouchBlend), lerp(-0.045, -0.15, crouchBlend)] : [-0.112, -0.045];
      const stanceR = crouchBlend > 0 ? [lerp(0.118, 0.14, crouchBlend), lerp(0.055, 0.13, crouchBlend)] : [0.118, 0.055];
      const footL_t = rot(stanceL[0], stanceL[1], footLT);
      const footR_t = rot(stanceR[0], stanceR[1], footRT);
      footL_t.x += dirX * gl.along * locoBlend;
      footL_t.z += dirZ * gl.along * locoBlend;
      footR_t.x += dirX * gr.along * locoBlend;
      footR_t.z += dirZ * gr.along * locoBlend;
      footL_t.y = ANKLE_Y + gl.lift * locoBlend + shuffleLiftL;
      footR_t.y = ANKLE_Y + gr.lift * locoBlend + shuffleLiftR;
      let pitchL = gl.pitchF * locoBlend;
      let pitchR = gr.pitchF * locoBlend;
      let yawL = legYaw + lerp(0.1, 0.16, crouchBlend);
      let yawR = legYaw - lerp(0.32, 0.4, crouchBlend);

      // Ground probes so boots sit on ramps and stair edges
      if (!dead && !airborne && viewerDist < 40) {
        const cy = Math.cos(yaw);
        const sy = Math.sin(yaw);
        const probe = (fx, fz) => getGroundHeightAt(x + fx * cy + fz * sy, z - fx * sy + fz * cy, y + 0.55) - y;
        gOff.L = damp(gOff.L, clamp(probe(footL_t.x, footL_t.z), -0.28, 0.32), 18, dt);
        gOff.R = damp(gOff.R, clamp(probe(footR_t.x, footR_t.z), -0.28, 0.32), 18, dt);
      } else {
        gOff.L = damp(gOff.L, 0, 10, dt);
        gOff.R = damp(gOff.R, 0, 10, dt);
      }
      footL_t.y += gOff.L;
      footR_t.y += gOff.R;

      // In the air: tuck one knee, trail the other leg
      if (airBlend > 0.01) {
        footL_t.y += 0.22 * airBlend;
        footL_t.z -= 0.1 * airBlend;
        footR_t.y += 0.1 * airBlend;
        footR_t.z += 0.12 * airBlend;
        pitchL = lerp(pitchL, 0.25, airBlend);
        pitchR = lerp(pitchR, -0.5, airBlend);
      }

      // Kneel for plant / defuse: left foot forward, right knee on the ground
      if (actionBlend > 0.01) {
        const k = actionBlend;
        footL_t.lerp(_v4.set(-0.13, ANKLE_Y, -0.3), k);
        footR_t.lerp(_v4.set(0.13, 0.075, 0.27), k);
        pitchL = lerp(pitchL, 0, k);
        pitchR = lerp(pitchR, -1.05, k);
        yawL = lerp(yawL, 0.12, k);
        yawR = lerp(yawR, -0.1, k);
      }

      // ---- Pelvis ----
      const midL = phase - Math.PI * duty;
      const bobAmp = lerp(0.022, -0.034, runBlend) * (1 - crouchBlend * 0.6);
      const bob = bobAmp * Math.cos(2 * midL) * locoBlend;
      const sway = -0.022 * Math.cos(midL) * locoBlend * (1 - runBlend * 0.5);
      const breathe = Math.sin(idleTime * 1.9);
      const weightShift = Math.sin(idleTime * 0.37) * 0.012 * (1 - locoBlend) * (1 - actionBlend);
      let hipsY = HIPS_Y - STAND_DROP - crouchBlend * 0.33 - actionBlend * 0.44 + bob - landDip + airBlend * 0.04;
      hipsY += Math.min(gOff.L, gOff.R) * (1 - airBlend);
      let hipsX = sway + weightShift;
      let hipsZ = actionBlend * 0.02;
      const twist = -0.09 * Math.cos(phase) * locoBlend;
      const hipsYaw = legYaw * 0.65 + twist;
      const lean = (0.04 + 0.08 * runBlend) * locoBlend * Math.max(0, -dirZ * 0.8 + 0.2);
      let hipsPitch = -(0.2 * crouchBlend + 0.3 * actionBlend) - lean;
      let hipsRoll = 0.035 * Math.cos(midL) * locoBlend - weightShift * 1.5;

      // ---- Aim & upper body ----
      const aimPitch = clamp(pitch, -1.2, 1.2);
      const strafeLean = clamp(-smoothStrafe * 0.012, -0.08, 0.08);
      let spinePitch = 0.14 * crouchBlend - 0.3 * actionBlend + aimPitch * 0.15 + lean * 0.6;
      let chestPitch = -0.22 * actionBlend + aimPitch * 0.2 + breathe * 0.008 * (1 - locoBlend * 0.5) + fireKick * 0.035 + flinchX * 0.6;
      let chestRoll = strafeLean * 0.5 + flinchZ * 0.5;
      let neckRollExtra = flinchZ * 0.8;

      // Idle head movement: glance around every few seconds
      lookTimer -= dt;
      if (lookTimer <= 0) {
        lookTimer = 1.8 + Math.random() * 3.2;
        lookTarget = locoBlend > 0.5 || sinceShot < 2 ? 0 : (Math.random() - 0.5) * 0.7;
      }
      lookYaw = damp(lookYaw, lookTarget * (1 - actionBlend), 3, dt);

      // Death pose overrides
      let bodyRotX = 0;
      let bodyRotZ = 0;
      let bodyPosY = 0;
      let bodyPosZ = 0;
      let deathHeadZ = 0;
      let buckle = 0;
      let fall = 0;
      if (dead) {
        buckle = smooth(deathT / 0.32);
        const f = clamp01((deathT - 0.16) / 0.52);
        fall = f * f;
        const settle = deathT > 0.68 ? Math.exp(-(deathT - 0.68) * 9) * Math.sin((deathT - 0.68) * 30) * 0.05 : 0;
        hipsY -= buckle * 0.36 * (1 - fall * 0.85);
        if (deathVariant === 0) {
          bodyRotX = fall * 1.5 + settle;
          bodyPosZ = fall * 0.18;
          spinePitch += buckle * 0.25;
          chestPitch += buckle * 0.2;
        } else if (deathVariant === 1) {
          bodyRotX = -fall * 1.46 - settle;
          bodyPosZ = -fall * 0.22;
          spinePitch -= buckle * 0.35;
          chestPitch -= buckle * 0.2;
        } else {
          bodyRotZ = deathSide * (fall * 1.48 + settle);
          spinePitch -= buckle * 0.2;
          chestRoll += deathSide * buckle * 0.25;
        }
        bodyPosY = fall * 0.11;
        hipsPitch -= buckle * 0.15 * (1 - fall);
        deathHeadZ = deathSide * (0.2 + fall * 0.4);
      }
      body.rotation.set(bodyRotX, 0, bodyRotZ);
      body.position.set(0, bodyPosY, bodyPosZ);

      hips.position.set(hipsX, hipsY, hipsZ);
      hips.rotation.set(hipsPitch, hipsYaw, hipsRoll);
      spine.rotation.set(spinePitch, -hipsYaw * 0.55, strafeLean * 0.5);
      chest.rotation.set(chestPitch, -hipsYaw * 0.45, chestRoll);
      const upperPitch = hipsPitch + spinePitch + chestPitch;
      aim.rotation.set(aimPitch - upperPitch, 0, 0);

      // Head follows the aim, looks down at the gun during reloads and at the bomb when kneeling
      const reloadLook = reloadT >= 0 ? bump(reloadT, 0.0, 1.0) * 0.32 : 0;
      neck.rotation.set(
        clamp(aimPitch * 0.85 - upperPitch - reloadLook - actionBlend * 0.55 - buckle * 0.5, -1.0, 0.9),
        lookYaw,
        neckRollExtra + deathHeadZ
      );

      // ---- Gun pose within the aim frame ----
      const spec = gun?.spec;
      const hold = HOLDS[spec?.hold || 'rifle'];
      const lower = Math.max(lowerAmt, clamp01(actionBlend * 1.6));
      if (!droppedGun) {
        const gunBobY = Math.sin(phase * 2) * 0.008 * locoBlend;
        const gunBobX = Math.cos(phase) * 0.006 * locoBlend;
        const idleSway = Math.sin(idleTime * 1.3) * 0.003;
        let px = hold.pos.x + gunBobX;
        let py = hold.pos.y + gunBobY + idleSway + breathe * 0.002;
        let pz = hold.pos.z + fireKick * 0.04;
        let rx = hold.rot.x + fireKick * (spec?.hold === 'pistol' ? 0.16 : 0.07);
        let ry = hold.rot.y;
        let rz = hold.rot.z;
        if (reloadT >= 0 && spec?.reload) {
          const e = smooth(reloadT / 0.1) * (1 - smooth((reloadT - 0.84) / 0.14));
          const boltPhase = spec.reload === 'mag' ? bump(reloadT, 0.74, 0.92) : 0;
          if (spec.reload === 'pistol') {
            px -= 0.04 * e;
            py += 0.03 * e;
            pz += 0.12 * e;
            rx += 0.35 * e;
            rz += 0.25 * e;
          } else {
            px -= 0.06 * e;
            py += 0.02 * e;
            pz += 0.05 * e;
            rx += 0.22 * e;
            rz += (-0.42 + boltPhase * 0.3) * e;
          }
        }
        px += 0.02 * lower;
        py -= 0.24 * lower;
        pz += 0.1 * lower;
        rx -= 1.0 * lower;
        rz += 0.25 * lower;
        gunHolder.position.set(px, py, pz);
        gunHolder.rotation.set(rx, ry, rz);
        gunHolder.visible = actionBlend < 0.55;
      } else {
        const g = droppedGun;
        if (!g.rest) {
          g.vy -= 9.8 * dt;
          gunHolder.position.x += g.vx * dt;
          gunHolder.position.y += g.vy * dt;
          gunHolder.position.z += g.vz * dt;
          gunHolder.rotation.y += g.spin * dt;
          if (gunHolder.position.y <= 0.035) {
            gunHolder.position.y = 0.035;
            g.rest = true;
          }
        }
        gunHolder.rotation.x = damp(gunHolder.rotation.x, 0, 6, dt);
        gunHolder.rotation.z = damp(gunHolder.rotation.z, g.settleZ, 6, dt);
      }

      // Moving parts on the weapon itself
      if (gun) {
        if (gun.pump) {
          const pumpBack = sinceShot < 0.6 ? bump(sinceShot, 0.16, 0.5) : 0;
          const reloadPump = reloadT >= 0 ? bump(reloadT, 0.9, 1.0) : 0;
          gun.pump.position.z = -0.34 + 0.08 * Math.max(pumpBack, reloadPump);
        }
        if (gun.slide) gun.slide.position.z = -0.08 + (sinceShot < 0.12 ? 0.035 * bump(sinceShot, 0, 0.12) : 0) + (reloadT >= 0 ? 0.04 * bump(reloadT, 0.72, 0.86) : 0);
        if (gun.mag) {
          const ms = reloadT >= 0 ? reloadMagState(spec, reloadT) : null;
          gun.mag.visible = !ms || ms.inGun;
          if (handMag) handMag.visible = !!ms && ms.inHand && actionBlend < 0.3;
        } else if (handMag) {
          const ms = reloadT >= 0 ? reloadMagState(spec, reloadT) : null;
          handMag.visible = !!ms && ms.inHand;
        }
      }

      // ---- C4 visuals ----
      backC4.group.visible = hasBomb && !dead && !(actionType === 'plant' && actionTime > 0.25);
      const plantTime = GAME_MODES.defusal.plantTime;
      const pt = actionType === 'plant' ? clamp01(actionTime / plantTime) : 0;
      heldC4.group.visible = actionType === 'plant' && actionTime > 0.25 && !dead;
      if (actionType === 'plant') {
        const down = smooth((pt - 0.08) / 0.2);
        heldC4.group.position.set(lerp(0.03, 0.05, down), lerp(1.0, 0.012 + Math.min(gOff.L, gOff.R), down), lerp(-0.3, -0.42, down));
        heldC4.group.rotation.set(lerp(0.5, 0, down), 0, 0);
      }

      // ---- Matrices are needed from here on (IK works in world space) ----
      root.updateMatrixWorld(true);
      body.getWorldQuaternion(_qBody);
      chest.getWorldQuaternion(_qChest);

      // ---- Legs ----
      // Knees point over the toes; the right knee drops toward the floor when kneeling
      poleLegL.set(-Math.sin(yawL) - 0.08, 0.05, -Math.cos(yawL)).normalize();
      poleLegR.set(-Math.sin(yawR) * (1 - actionBlend) + 0.08, -0.6 * actionBlend, -Math.cos(yawR)).normalize();
      solveLeg(thighL, shinL, footL, footL_t, yawL, pitchL, poleLegL);
      solveLeg(thighR, shinR, footR, footR_t, yawR, pitchR, poleLegR);

      // ---- Arms ----
      if (gun && !droppedGun) {
        gun.group.updateMatrixWorld(true);
        gun.group.getWorldQuaternion(_qGun);
        const gm = gun.group.matrixWorld;
        const hk = spec.hold;

        // Right hand
        if (hk === 'knife') handTarget(tgt.R, spec.grip, POSE.knifeR, gm, _qGun);
        else if (hk === 'grenade') handTarget(tgt.R, spec.grip, POSE.nadeR, gm, _qGun);
        else handTarget(tgt.R, spec.grip, POSE.gripR, gm, _qGun);
        if (hk === 'rifle' || hk === 'pistol') tgt.R.curl[0] = lerp(0.42, 0.85, triggerPull);
        // Sniper: work the bolt with the right hand after each shot
        if (spec.bolt && currentWeapon === 'awp' && sinceShot < 1.2) {
          const bc = bump(sinceShot, 0.3, 1.1);
          if (bc > 0) {
            handTarget(alt, V(spec.bolt.x + 0.01, spec.bolt.y, spec.bolt.z + 0.06 * bump(sinceShot, 0.45, 0.95)), POSE.boltR, gm, _qGun);
            blendInto(tgt.R, alt, bc);
          }
          if (gun.bolt) gun.bolt.position.z = -0.02 + 0.06 * bump(sinceShot, 0.45, 0.95);
        }
        tgt.R.pole.copy(hold.poleR).applyQuaternion(_qChest);

        // Left hand
        const keys = reloadT >= 0 && spec.reload ? gun.keys : null;
        if (keys) {
          let k = 0;
          while (k < keys.length - 2 && keys[k + 1].t <= reloadT) k++;
          const a = keys[k];
          const b = keys[k + 1];
          const u = smooth((reloadT - a.t) / Math.max(0.001, b.t - a.t));
          const frameOf = (key) => (key.s === 'gun' ? [gm, _qGun] : [chest.matrixWorld, _qChest]);
          const [fmA, fqA] = frameOf(a);
          handTarget(tgt.L, a.p, POSE[a.pose], fmA, fqA);
          const [fmB, fqB] = frameOf(b);
          handTarget(alt, b.p, POSE[b.pose], fmB, fqB);
          blendInto(tgt.L, alt, u);
        } else if (hk === 'rifle') {
          handTarget(tgt.L, spec.fore, POSE.foreL, gm, _qGun);
          if (gun.pump && sinceShot < 0.6) {
            // Rack the pump after each shotgun blast
            const pb = bump(sinceShot, 0.16, 0.5);
            handTarget(alt, V(spec.fore.x, spec.fore.y, spec.fore.z + 0.08), POSE.foreL, gm, _qGun);
            blendInto(tgt.L, alt, pb);
          }
        } else if (hk === 'pistol') {
          handTarget(tgt.L, V(spec.grip.x - 0.028, spec.grip.y - 0.01, spec.grip.z + 0.004), POSE.supportL, gm, _qGun);
        } else if (hk === 'grenade') {
          handTarget(tgt.L, V(-0.25, -0.03, -0.3), POSE.guardL, chest.matrixWorld, _qChest);
        } else {
          handTarget(tgt.L, V(-0.24, -0.42, -0.1 + Math.sin(phase) * 0.1 * locoBlend), POSE.freeL, chest.matrixWorld, _qChest);
        }
        tgt.L.pole.copy(hold.poleL).applyQuaternion(_qChest);

        // Weapon lowered (switching): support hand comes off the gun
        if (lowerAmt > 0.01 && !keys) {
          handTarget(alt, V(-0.22, -0.36, -0.14), POSE.freeL, chest.matrixWorld, _qChest);
          blendInto(tgt.L, alt, lowerAmt * 0.8);
        }
      } else {
        handTarget(tgt.R, V(0.24, -0.42, -0.08), POSE.freeL, chest.matrixWorld, _qChest);
        handTarget(tgt.L, V(-0.24, -0.42, -0.08), POSE.freeL, chest.matrixWorld, _qChest);
        tgt.R.pole.set(0.6, -0.7, 0.4).applyQuaternion(_qChest);
        tgt.L.pole.set(-0.6, -0.7, 0.4).applyQuaternion(_qChest);
      }

      // Plant / defuse hand work
      if (actionBlend > 0.01) {
        const bm = body.matrixWorld;
        if (actionType === 'plant') {
          heldC4.group.updateMatrixWorld(true);
          const cm = heldC4.group.matrixWorld;
          const cq = heldC4.group.getWorldQuaternion(cqTmp);
          // Left hand steadies the charge from its side
          handTarget(alt, C4_GRAB_L, C4_HOLD_L, cm, cq);
          blendInto(tgt.L, alt, actionBlend);
          // Right hand: carries the C4 down, then types the code with the index finger
          const typing = smooth((pt - 0.3) / 0.05);
          if (typing < 1) {
            handTarget(alt, C4_GRAB_R, C4_HOLD_R, cm, cq);
            blendInto(tgt.R, alt, actionBlend * (1 - typing));
          }
          if (typing > 0) {
            const tp = clamp01((pt - 0.34) / 0.56);
            const idx = Math.min(KEY_SEQUENCE.length - 1, Math.floor(tp * KEY_SEQUENCE.length));
            const frac = tp * KEY_SEQUENCE.length - idx;
            const press = pt > 0.34 && pt < 0.9 ? bump(frac, 0.25, 0.75) : 0;
            if (pt > 0.34 && pt < 0.9 && frac > 0.5 && idx !== lastKeyIdx) {
              lastKeyIdx = idx;
              heldC4.setDisplay('*'.repeat(idx + 1));
              onKeyBeep?.(x, z);
            }
            const key = heldC4.keyPositions[KEY_SEQUENCE[idx]];
            // The index tip sits ~0.1 m beyond the palm point along the finger and 2.6 cm toward
            // the thumb side: hover just above the key and dip onto it on each press.
            pTmp.set(key.x + 0.026, key.y + 0.066 - press * 0.019, key.z + 0.086);
            handTarget(alt, pTmp, C4_TYPE_R, cm, cq);
            blendInto(tgt.R, alt, actionBlend * typing);
          }
        } else if (actionType === 'defuse') {
          // Both hands working on the charge in front of the knees
          const w1 = Math.sin(actionTime * 7.3) * 0.02;
          const w2 = Math.cos(actionTime * 5.1) * 0.025;
          handTarget(alt, pTmp.set(-0.08, 0.1, -0.44), DEFUSE_L, bm, _qBody);
          blendInto(tgt.L, alt, defuseBlend);
          handTarget(alt, pTmp.set(0.06 + w2, 0.11 + Math.abs(w1), -0.46 + w1), DEFUSE_R, bm, _qBody);
          blendInto(tgt.R, alt, defuseBlend);
        }
        _v4.set(0.75, -0.25, 0.6).normalize().applyQuaternion(_qChest);
        tgt.R.pole.lerp(_v4, actionBlend).normalize();
        _v4.set(-0.75, -0.25, 0.6).normalize().applyQuaternion(_qChest);
        tgt.L.pole.lerp(_v4, actionBlend).normalize();
      }

      // Death: arms go limp and splay as the body hits the floor
      if (dead) {
        const bm = body.matrixWorld;
        const spread = fall;
        const startY = 0.78 + (hipsY - HIPS_Y);
        if (deathVariant === 2) {
          // Lying on one side: the lower arm stretches out along the floor, the upper arm drapes over the chest
          const upS = deathSide > 0 ? 1 : -1;
          const upPos = pTmp.set(lerp(upS * 0.3, upS * 0.06, spread), lerp(startY, 1.0, spread), lerp(-0.12, -0.3, spread));
          handTarget(upS > 0 ? tgt.R : tgt.L, upPos, upS > 0 ? LIMP_R : LIMP_L, bm, _qBody);
          const dnPos = pTmp.set(lerp(-upS * 0.3, -upS * 0.42, spread), lerp(startY, 1.5, spread), lerp(-0.12, -0.12, spread));
          handTarget(upS > 0 ? tgt.L : tgt.R, dnPos, upS > 0 ? LIMP_L : LIMP_R, bm, _qBody);
        } else {
          const yH = lerp(startY, deathVariant === 0 ? 1.45 : 1.1, spread);
          handTarget(tgt.L, pTmp.set(lerp(-0.3, -0.62, spread), yH, lerp(-0.12, 0.02, spread)), LIMP_L, bm, _qBody);
          handTarget(tgt.R, pTmp.set(lerp(0.3, 0.5, spread), yH - 0.15 * spread, lerp(-0.16, -0.12, spread)), LIMP_R, bm, _qBody);
        }
        tgt.L.pole.set(-0.4, -0.3, 0.8).applyQuaternion(_qBody);
        tgt.R.pole.set(0.4, -0.3, 0.8).applyQuaternion(_qBody);
      }

      solveArm(armR, tgt.R);
      solveArm(armL, tgt.L);
    },
    dispose() {
      disposed = true;
      labelTex.dispose();
      backC4.dispose();
      heldC4.dispose();
    },
  };
}
