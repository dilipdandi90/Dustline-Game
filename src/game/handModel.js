import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Articulated gloved hand shared by third-person operators and the first-person C4 rig.
// Local frame: wrist at origin, fingers extend along -Y, palm faces -Z, back of hand +Z.
// Thumb sits on +X for a right hand and on -X for a left hand.

const geoCache = new Map();
function geo(key, make) {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

// [x, knuckleY, proximal length, distal length, radius]
const FINGERS = [
  [0.026, -0.086, 0.036, 0.03, 0.0098], // index
  [0.0085, -0.09, 0.04, 0.033, 0.0103], // middle
  [-0.0095, -0.088, 0.037, 0.031, 0.0097], // ring
  [-0.0265, -0.081, 0.029, 0.025, 0.0086], // pinky
];

export function createHand({ side = 'right', gloveMat, padMat, cuffMat = null, detail = 'high' }) {
  const s = side === 'right' ? 1 : -1;
  const root = new THREE.Group();
  root.name = `Hand_${side}`;
  const seg = detail === 'high' ? 8 : 5;

  // Palm block + rounded heel of the hand
  const palm = new THREE.Mesh(geo('palm', () => new RoundedBoxGeometry(0.074, 0.08, 0.03, 2, 0.011)), gloveMat);
  palm.position.set(0, -0.047, 0);
  root.add(palm);
  const heel = new THREE.Mesh(geo('heel', () => new THREE.SphereGeometry(0.03, 10, 8)), gloveMat);
  heel.scale.set(1.15, 0.8, 0.62);
  heel.position.set(-s * 0.008, -0.016, -0.004);
  root.add(heel);

  // Glove cuff with velcro strap
  const cuff = new THREE.Mesh(geo('cuff', () => new THREE.CylinderGeometry(0.035, 0.037, 0.042, 12)), cuffMat || gloveMat);
  cuff.scale.set(1, 1, 0.74);
  cuff.position.set(0, 0.008, 0);
  root.add(cuff);
  const strap = new THREE.Mesh(geo('strap', () => new RoundedBoxGeometry(0.05, 0.016, 0.006, 1, 0.002)), padMat);
  strap.position.set(0, 0.004, 0.027);
  root.add(strap);

  // Hard knuckle protector over the back of the hand
  const pad = new THREE.Mesh(geo('pad', () => new RoundedBoxGeometry(0.07, 0.024, 0.012, 1, 0.004)), padMat);
  pad.position.set(0, -0.079, 0.018);
  root.add(pad);

  const fingerGroup = new THREE.Group();
  root.add(fingerGroup);
  const fingers = [];
  for (const [fx, fy, l1, l2, r] of FINGERS) {
    const base = new THREE.Group();
    base.position.set(s * fx, fy, 0);
    const p1 = new THREE.Mesh(geo(`f1_${l1}_${r}_${seg}`, () => new THREE.CapsuleGeometry(r, l1 - r, 3, seg)), gloveMat);
    p1.position.y = -l1 / 2;
    base.add(p1);
    const mid = new THREE.Group();
    mid.position.y = -l1;
    base.add(mid);
    const p2 = new THREE.Mesh(geo(`f2_${l2}_${r}_${seg}`, () => new THREE.CapsuleGeometry(r * 0.9, l2 - r, 3, seg)), gloveMat);
    p2.position.y = -l2 / 2;
    mid.add(p2);
    fingerGroup.add(base);
    fingers.push({ base, mid });
  }

  // Thumb: angled out from the side of the palm, opposable toward the index
  const thumbRoot = new THREE.Group();
  thumbRoot.position.set(s * 0.032, -0.022, -0.009);
  const t1 = new THREE.Mesh(geo(`t1_${seg}`, () => new THREE.CapsuleGeometry(0.011, 0.026, 3, seg)), gloveMat);
  t1.position.y = -0.019;
  thumbRoot.add(t1);
  const thumbMid = new THREE.Group();
  thumbMid.position.y = -0.038;
  thumbRoot.add(thumbMid);
  const t2 = new THREE.Mesh(geo(`t2_${seg}`, () => new THREE.CapsuleGeometry(0.0102, 0.02, 3, seg)), gloveMat);
  t2.position.y = -0.016;
  thumbMid.add(t2);
  fingerGroup.add(thumbRoot);

  const curls = [0.4, 0.4, 0.4, 0.4, 0.4];

  function apply() {
    for (let i = 0; i < 4; i++) {
      const c = curls[i];
      fingers[i].base.rotation.x = c * 0.95;
      fingers[i].mid.rotation.x = c * 1.3;
      // Fingers fan slightly apart when open, close together when gripping
      fingers[i].base.rotation.z = s * (1.5 - i) * 0.05 * (1 - Math.min(1, c));
    }
    const tc = curls[4];
    thumbRoot.rotation.set(0.35 + tc * 0.55, 0, s * (0.62 - tc * 0.5));
    thumbMid.rotation.x = tc * 0.75;
  }
  apply();

  return {
    root,
    side,
    // index, middle, ring, pinky, thumb (0 = straight, ~1.2 = tight fist)
    setCurl(index, middle = index, ring = middle, pinky = ring, thumb = 0.5) {
      curls[0] = index;
      curls[1] = middle;
      curls[2] = ring;
      curls[3] = pinky;
      curls[4] = thumb;
      apply();
    },
    setDetail(high) {
      fingerGroup.visible = high;
    },
    setMaterials(glove, padM, cuffM = null) {
      root.traverse((o) => {
        if (!o.isMesh) return;
        if (o === pad || o === strap) o.material = padM;
        else if (o === cuff) o.material = cuffM || glove;
        else o.material = glove;
      });
    },
  };
}

const _hx = new THREE.Vector3();
const _hy = new THREE.Vector3();
const _hz = new THREE.Vector3();
const _hm = new THREE.Matrix4();

// Quaternion for a hand whose fingers point along fingerDir and whose palm faces palmNormal.
export function handQuaternion(fingerDir, palmNormal, out = new THREE.Quaternion()) {
  _hy.copy(fingerDir).normalize().negate();
  _hz.copy(palmNormal).normalize().negate();
  _hx.crossVectors(_hy, _hz);
  if (_hx.lengthSq() < 1e-6) _hx.set(1, 0, 0);
  _hx.normalize();
  _hz.crossVectors(_hx, _hy).normalize();
  _hm.makeBasis(_hx, _hy, _hz);
  return out.setFromRotationMatrix(_hm);
}
