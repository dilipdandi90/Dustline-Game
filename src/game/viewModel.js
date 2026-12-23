import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createHand, handQuaternion } from './handModel.js';
import { createC4Model } from './c4Model.js';
import { soundEngine } from './audio.js';

// Typing order on the C4 keypad (3x4 grid indices) - kept in sync with the third-person model
const KEY_SEQUENCE = [6, 2, 4, 4, 5, 9, 7];
const smooth01 = (t) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};
const bump01 = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(Math.PI * ((t - a) / (b - a))));

const BLENDER_WEAPONS = {
  ak47: { url: '/models/ak47_rigged.glb', rigged: true, muzzleZ: -0.78, gripZ: 0.0, foreZ: -0.32 },
  shotgun: { url: '/models/shotgun.glb', muzzleZ: -0.78, gripZ: 0.02, foreZ: -0.34 },
  awp: { url: '/models/awp.glb', muzzleZ: -0.92, gripZ: 0.02, foreZ: -0.32 },
  m4a1: { url: '/models/m4a1.glb', muzzleZ: -0.76, gripZ: 0.0, foreZ: -0.31 },
  deagle: { url: '/models/deagle.glb', muzzleZ: -0.26, gripZ: 0.0, foreZ: -0.07 },
};

const gltfCache = new Map();
const gltfLoader = new GLTFLoader();

function loadWeaponGlb(id, onLoad) {
  const cfg = BLENDER_WEAPONS[id];
  if (!cfg) return;
  if (gltfCache.has(id)) {
    const cached = gltfCache.get(id);
    const cloned = cfg.rigged ? SkeletonUtils.clone(cached.root) : cached.root.clone(true);
    onLoad(cloned, cached.animations, cfg);
    return;
  }
  gltfLoader.load(
    cfg.url,
    (gltf) => {
      const root = gltf.scene;
      root.traverse((obj) => {
        if (obj.isMesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
          obj.frustumCulled = false;
          if (obj.material) {
            obj.material.envMapIntensity = 1.35;
            obj.material.needsUpdate = true;
          }
        }
      });
      const animations = gltf.animations || [];
      gltfCache.set(id, { root, animations });
      const cloned = cfg.rigged ? SkeletonUtils.clone(root) : root.clone(true);
      onLoad(cloned, animations, cfg);
    },
    undefined,
    () => {
      // Keep clean procedural fallback silently if .glb fails to load
    }
  );
}

// First-person weapon viewmodel system rendered in a dedicated wall-clip-free weaponScene
export function createViewModel(weaponScene) {
  const anchor = new THREE.Group();
  weaponScene.add(anchor);

  const gunRoot = new THREE.Group();
  anchor.add(gunRoot);

  // Shared PBR materials (tuned lighter so weapons stay crisp and readable in sunlight & shadow)
  const matMetal = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.34, metalness: 0.72 });
  const matDark = new THREE.MeshStandardMaterial({ color: 0x333b45, roughness: 0.42, metalness: 0.6 });
  const matSteel = new THREE.MeshStandardMaterial({ color: 0xb6c2ce, roughness: 0.24, metalness: 0.85 });
  const matWood = new THREE.MeshStandardMaterial({ color: 0x9b5b2e, roughness: 0.65, metalness: 0.05 });
  const matOlive = new THREE.MeshStandardMaterial({ color: 0x5c724e, roughness: 0.58, metalness: 0.18 });
  const matGlove = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.82, metalness: 0.08 });
  const matSleeve = new THREE.MeshStandardMaterial({ color: 0x36506b, roughness: 0.88 });
  const matGrenade = new THREE.MeshStandardMaterial({ color: 0x556b44, roughness: 0.52, metalness: 0.3 });
  const matLens = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.08, metalness: 0.95, emissive: 0x0c4a6e, emissiveIntensity: 0.35 });

  // Soft dedicated fill light so the weapon never turns pitch black
  const vmLight = new THREE.PointLight(0xfff4e0, 1.35, 3.2);
  vmLight.position.set(0.15, 0.38, 0.22);
  anchor.add(vmLight);

  // Muzzle flash sprite/mesh
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffd26a,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flashMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), flashMat);
  const flashLight = new THREE.PointLight(0xffb74d, 0, 6);
  anchor.add(flashLight);

  function addBox(parent, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  }

  function addCyl(parent, rt, rb, len, mat, x, y, z, rx = Math.PI / 2) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, 10), mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    parent.add(m);
    return m;
  }

  function addHands(g, gripZ = 0.0, foreZ = -0.3) {
    // Clean, snug rounded hands & sleeves hugging tightly under the weapon (no floating bars/rods!)
    const handGeo = new THREE.CapsuleGeometry(0.032, 0.036, 6, 12);
    const armGeo = new THREE.CapsuleGeometry(0.034, 0.24, 6, 12);

    // Right trigger hand (tucked directly under receiver pistol grip)
    const rHand = new THREE.Mesh(handGeo, matGlove);
    rHand.position.set(0.002, -0.088, gripZ);
    rHand.rotation.x = Math.PI * 0.42;
    g.add(rHand);

    const rArm = new THREE.Mesh(armGeo, matSleeve);
    rArm.position.set(0.042, -0.145, gripZ + 0.14);
    rArm.rotation.set(Math.PI * 0.42, 0, -0.22);
    g.add(rArm);

    // Left support hand (cupped snug right underneath handguard/pump)
    if (currentWeapon !== 'deagle' && currentWeapon !== 'knife' && currentWeapon !== 'hegrenade') {
      const lHand = new THREE.Mesh(handGeo, matGlove);
      lHand.position.set(-0.004, -0.048, foreZ);
      lHand.rotation.set(Math.PI * 0.48, 0, 0.15);
      g.add(lHand);

      const lArm = new THREE.Mesh(armGeo, matSleeve);
      lArm.position.set(-0.068, -0.128, foreZ + 0.16);
      lArm.rotation.set(Math.PI * 0.4, 0.28, 0.34);
      g.add(lArm);
    }
  }

  let muzzleZ = -0.68;
  let currentWeapon = null;

  function buildMesh(id, team = 'ct') {
    while (gunRoot.children.length > 0) gunRoot.remove(gunRoot.children[0]);
    matSleeve.color.setHex(team === 'ct' ? 0x26394c : 0x675b44);

    if (id === 'ak47') {
      addBox(gunRoot, 0.056, 0.078, 0.34, matMetal, 0, 0, -0.12);
      addBox(gunRoot, 0.048, 0.065, 0.24, matWood, 0, -0.015, 0.14); // stock
      addBox(gunRoot, 0.05, 0.068, 0.016, matDark, 0, -0.015, 0.265); // buttplate
      addBox(gunRoot, 0.058, 0.066, 0.22, matWood, 0, 0.005, -0.34); // handguard
      addCyl(gunRoot, 0.012, 0.013, 0.34, matDark, 0, 0.016, -0.58); // barrel
      addCyl(gunRoot, 0.004, 0.004, 0.28, matSteel, 0, -0.005, -0.55); // cleaning rod
      addCyl(gunRoot, 0.012, 0.012, 0.24, matMetal, 0, 0.044, -0.34); // gas tube
      addBox(gunRoot, 0.036, 0.11, 0.046, matWood, 0, -0.082, -0.02, 0, 0, 0); // straight pistol grip
      addBox(gunRoot, 0.012, 0.03, 0.06, matDark, 0, -0.05, -0.075); // trigger guard
      addBox(gunRoot, 0.036, 0.16, 0.058, matDark, 0, -0.1, -0.17, 0, 0, 0); // straight mag
      addBox(gunRoot, 0.024, 0.018, 0.05, matDark, 0, 0.048, -0.19); // rear sight block
      addBox(gunRoot, 0.012, 0.032, 0.012, matDark, 0, 0.056, -0.64); // front sight
      addBox(gunRoot, 0.032, 0.025, 0.05, matSteel, 0.025, 0.01, -0.05); // bolt handle
      addBox(gunRoot, 0.01, 0.012, 0.045, matSteel, 0.031, -0.004, -0.01); // selector lever
      addHands(gunRoot, -0.02, -0.32);
      muzzleZ = -0.78;
    } else if (id === 'm4a1') {
      addBox(gunRoot, 0.054, 0.076, 0.32, matDark, 0, 0, -0.12);
      addBox(gunRoot, 0.046, 0.08, 0.22, matMetal, 0, -0.01, 0.14); // stock
      addBox(gunRoot, 0.056, 0.062, 0.26, matMetal, 0, 0.008, -0.36); // quad rail
      addBox(gunRoot, 0.042, 0.018, 0.34, matSteel, 0, 0.046, -0.2); // picatinny rail
      addCyl(gunRoot, 0.02, 0.02, 0.24, matDark, 0, 0.015, -0.62); // suppressor
      addBox(gunRoot, 0.022, 0.026, 0.085, matMetal, 0.038, 0.004, -0.36); // tactical flashlight
      addBox(gunRoot, 0.014, 0.014, 0.008, matLens, 0.038, 0.004, -0.405); // flashlight lens
      addBox(gunRoot, 0.036, 0.11, 0.046, matDark, 0, -0.082, -0.02, 0, 0, 0); // straight pistol grip
      addBox(gunRoot, 0.012, 0.028, 0.058, matDark, 0, -0.048, -0.072); // trigger guard
      addBox(gunRoot, 0.036, 0.15, 0.056, matMetal, 0, -0.095, -0.16, 0, 0, 0); // straight mag
      // Compact holographic sight with lens glow
      addBox(gunRoot, 0.04, 0.04, 0.065, matDark, 0, 0.072, -0.08);
      addBox(gunRoot, 0.028, 0.024, 0.008, matLens, 0, 0.072, -0.114);
      addBox(gunRoot, 0.006, 0.006, 0.006, new THREE.MeshBasicMaterial({ color: 0xef4444 }), 0, 0.072, -0.095);
      addHands(gunRoot, -0.02, -0.31);
      muzzleZ = -0.78;
    } else if (id === 'shotgun') {
      // M870 12-Gauge Pump Shotgun — straight, level, crisp silhouette
      addBox(gunRoot, 0.062, 0.08, 0.3, matMetal, 0, 0.005, -0.08); // receiver
      addBox(gunRoot, 0.048, 0.072, 0.28, matWood, 0, -0.015, 0.18); // wooden stock
      addBox(gunRoot, 0.052, 0.075, 0.016, matDark, 0, -0.015, 0.325); // buttpad
      addCyl(gunRoot, 0.017, 0.017, 0.54, matDark, 0, 0.025, -0.49); // top barrel
      addCyl(gunRoot, 0.015, 0.015, 0.44, matMetal, 0, -0.014, -0.44); // tube magazine
      addBox(gunRoot, 0.054, 0.054, 0.22, matWood, 0, -0.024, -0.34); // pump forend
      addBox(gunRoot, 0.036, 0.105, 0.048, matWood, 0, -0.078, 0.02); // straight grip
      addBox(gunRoot, 0.012, 0.028, 0.058, matDark, 0, -0.045, -0.04); // trigger guard
      addBox(gunRoot, 0.012, 0.018, 0.014, matSteel, 0.032, 0.012, -0.08); // ejection port
      addBox(gunRoot, 0.008, 0.018, 0.008, new THREE.MeshBasicMaterial({ color: 0xf59e0b }), 0, 0.046, -0.74); // brass bead sight
      addHands(gunRoot, 0.02, -0.34);
      muzzleZ = -0.78;
    } else if (id === 'awp') {
      addBox(gunRoot, 0.06, 0.078, 0.56, matOlive, 0, -0.01, -0.12);
      addBox(gunRoot, 0.05, 0.095, 0.25, matOlive, 0, -0.02, 0.24);
      addBox(gunRoot, 0.044, 0.022, 0.14, matDark, 0, 0.035, 0.22); // cheek rest
      addCyl(gunRoot, 0.013, 0.016, 0.58, matDark, 0, 0.025, -0.58); // long barrel
      addBox(gunRoot, 0.038, 0.038, 0.08, matSteel, 0, 0.025, -0.88); // muzzle brake
      // Folded bipod legs
      addCyl(gunRoot, 0.007, 0.007, 0.22, matMetal, -0.032, -0.03, -0.46);
      addCyl(gunRoot, 0.007, 0.007, 0.22, matMetal, 0.032, -0.03, -0.46);
      // Large sniper optic with glass lens
      addCyl(gunRoot, 0.026, 0.022, 0.3, matDark, 0, 0.082, -0.16);
      addCyl(gunRoot, 0.031, 0.031, 0.06, matDark, 0, 0.082, -0.32);
      addCyl(gunRoot, 0.024, 0.024, 0.012, matLens, 0, 0.082, -0.352);
      addBox(gunRoot, 0.04, 0.04, 0.05, matMetal, 0, 0.05, -0.1);
      addBox(gunRoot, 0.04, 0.04, 0.05, matMetal, 0, 0.05, -0.22);
      addHands(gunRoot, 0.0, -0.32);
      muzzleZ = -0.94;
    } else if (id === 'mp5') {
      addBox(gunRoot, 0.052, 0.074, 0.28, matDark, 0, 0, -0.1);
      addBox(gunRoot, 0.05, 0.056, 0.16, matMetal, 0, 0.006, -0.28);
      addBox(gunRoot, 0.042, 0.052, 0.18, matDark, 0, 0.0, 0.12); // collapsible stock
      addCyl(gunRoot, 0.02, 0.02, 0.22, matDark, 0, 0.012, -0.46); // integral suppressor
      addBox(gunRoot, 0.034, 0.1, 0.044, matDark, 0, -0.08, 0.0, 0, 0, 0); // straight grip
      addBox(gunRoot, 0.032, 0.155, 0.045, matDark, 0, -0.1, -0.18, 0, 0, 0); // straight SMG mag
      addBox(gunRoot, 0.034, 0.034, 0.05, matMetal, 0, 0.055, -0.05);
      addBox(gunRoot, 0.012, 0.022, 0.012, matSteel, 0.024, 0.025, -0.3); // charging handle
      addHands(gunRoot, 0.0, -0.24);
      muzzleZ = -0.6;
    } else if (id === 'deagle') {
      addBox(gunRoot, 0.046, 0.058, 0.26, matSteel, 0, 0.02, -0.14); // beefy chrome slide
      addBox(gunRoot, 0.042, 0.032, 0.24, matDark, 0, -0.018, -0.12);
      addBox(gunRoot, 0.048, 0.02, 0.045, matDark, 0, 0.024, -0.04); // slide serration block
      addBox(gunRoot, 0.04, 0.12, 0.052, matDark, 0, -0.075, -0.02, 0, 0, 0); // straight grip
      addBox(gunRoot, 0.01, 0.024, 0.048, matDark, 0, -0.046, -0.072); // trigger guard
      addBox(gunRoot, 0.01, 0.022, 0.014, matDark, 0, 0.056, -0.24); // front sight
      addBox(gunRoot, 0.032, 0.018, 0.014, matDark, 0, 0.056, -0.025); // rear sight
      addHands(gunRoot, -0.02, -0.08);
      muzzleZ = -0.32;
    } else if (id === 'knife') {
      addBox(gunRoot, 0.03, 0.036, 0.14, matDark, 0.0, -0.02, -0.06, 0, 0, 0);
      addBox(gunRoot, 0.012, 0.04, 0.24, matSteel, 0.0, 0.0, -0.23, 0, 0, 0);
      addHands(gunRoot, -0.02, -0.12);
      muzzleZ = -0.3;
    } else if (id === 'hegrenade') {
      // Detailed fragmentation HE grenade with ribs, spoon lever & pin ring
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 12), matGrenade);
      body.scale.set(0.95, 1.12, 0.95);
      body.position.set(0.0, -0.01, -0.16);
      gunRoot.add(body);
      for (const ry of [-0.032, -0.008, 0.016]) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.006, 6, 14), matDark);
        rib.rotation.x = Math.PI / 2;
        rib.position.set(0.0, ry, -0.16);
        gunRoot.add(rib);
      }
      addBox(gunRoot, 0.026, 0.034, 0.028, matMetal, 0.0, 0.056, -0.16); // fuse head
      addBox(gunRoot, 0.012, 0.085, 0.02, matSteel, 0.024, 0.02, -0.16, 0, 0, -0.15); // spoon lever
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.003, 6, 12), matSteel);
      ring.position.set(-0.024, 0.056, -0.16);
      gunRoot.add(ring);
      addHands(gunRoot, -0.02, -0.14);
      muzzleZ = -0.24;
    }

    flashMesh.position.set(0, 0.02, muzzleZ);
    flashLight.position.set(0, 0.02, muzzleZ);
    if (!flashMesh.parent) gunRoot.add(flashMesh);
    currentWeapon = id;

    // Upgrade seamlessly to real Blender 5.3 beveled PBR .glb model + real sculpted hands once loaded!
    if (BLENDER_WEAPONS[id]) {
      loadWeaponGlb(id, (glbModel, animations, cfg) => {
        if (currentWeapon !== id) return;
        if (mixer) {
          mixer.stopAllAction();
          mixer = null;
          activeActions = null;
        }
        while (gunRoot.children.length > 0) gunRoot.remove(gunRoot.children[0]);
        glbModel.traverse((obj) => {
          if (obj.isMesh && obj.material && obj.material.name && obj.material.name.startsWith('TacSleeve')) {
            obj.material = obj.material.clone();
            obj.material.color.setHex(team === 'ct' ? 0x26394c : 0x5c513c);
          }
        });
        gunRoot.add(glbModel);

        if (cfg.rigged && animations.length > 0) {
          mixer = new THREE.AnimationMixer(glbModel);
          const findClip = (name) => THREE.AnimationClip.findByName(animations, name);
          const idleClip = findClip('Idle');
          const fireClip = findClip('Fire');
          const reloadClip = findClip('Reload');
          const equipClip = findClip('Equip');
          activeActions = {
            idle: idleClip ? mixer.clipAction(idleClip) : null,
            fire: fireClip ? mixer.clipAction(fireClip) : null,
            reload: reloadClip ? mixer.clipAction(reloadClip) : null,
            equip: equipClip ? mixer.clipAction(equipClip) : null,
          };
          if (activeActions.fire) activeActions.fire.setLoop(THREE.LoopOnce, 1);
          if (activeActions.reload) {
            activeActions.reload.setLoop(THREE.LoopOnce, 1);
            activeActions.reload.clampWhenFinished = true;
          }
          if (activeActions.equip) activeActions.equip.setLoop(THREE.LoopOnce, 1);
          if (activeActions.idle) activeActions.idle.play();
          if (activeActions.equip) activeActions.equip.reset().play();
        }

        muzzleZ = cfg.muzzleZ;
        flashMesh.position.set(0, 0.02, muzzleZ);
        flashLight.position.set(0, 0.02, muzzleZ);
        gunRoot.add(flashMesh);
      });
    } else if (mixer) {
      mixer.stopAllAction();
      mixer = null;
      activeActions = null;
    }
  }

  // ---- First-person C4 / defuse hands ----
  const c4Rig = new THREE.Group();
  c4Rig.visible = false;
  weaponScene.add(c4Rig);
  const fpC4 = createC4Model();
  c4Rig.add(fpC4.group);
  const c4Light = new THREE.PointLight(0xfff1dc, 1.1, 1.6);
  c4Light.position.set(0.05, 0.35, 0.25);
  c4Rig.add(c4Light);
  const fpHandL = createHand({ side: 'left', gloveMat: matGlove, padMat: matDark });
  const fpHandR = createHand({ side: 'right', gloveMat: matGlove, padMat: matDark });
  c4Rig.add(fpHandL.root, fpHandR.root);
  const sleeveGeo = new THREE.CylinderGeometry(0.036, 0.046, 1, 14, 1, true);
  const sleeveL = new THREE.Mesh(sleeveGeo, matSleeve);
  const sleeveR = new THREE.Mesh(sleeveGeo, matSleeve);
  sleeveL.visible = false;
  sleeveR.visible = false;
  weaponScene.add(sleeveL, sleeveR);
  const elbowL = new THREE.Vector3(-0.2, -0.46, 0.02);
  const elbowR = new THREE.Vector3(0.22, -0.44, 0.04);
  const _fpV1 = new THREE.Vector3();
  const _fpV2 = new THREE.Vector3();
  const _fpV3 = new THREE.Vector3();
  const _fpUp = new THREE.Vector3(0, 1, 0);
  let actionLower = 0;
  let fpLastKey = -1;
  let fpActionType = null;
  let fpActionTime = 0;

  // Place a hand (wrist position from a palm point) in the C4 rig frame
  function placeHand(hand, P, fd, pn, r) {
    _fpV1.copy(fd).normalize();
    _fpV2.copy(pn).normalize();
    hand.root.position.copy(P).addScaledVector(_fpV2, -r).addScaledVector(_fpV1, -0.05);
    handQuaternion(fd, pn, hand.root.quaternion);
  }

  function placeSleeve(mesh, hand, elbow) {
    hand.root.getWorldPosition(_fpV3);
    _fpV1.subVectors(_fpV3, elbow);
    const len = _fpV1.length();
    mesh.position.copy(elbow).addScaledVector(_fpV1, 0.5);
    mesh.quaternion.setFromUnitVectors(_fpUp, _fpV1.normalize());
    mesh.scale.set(1, len, 1);
  }

  const vC4L = new THREE.Vector3(-0.16, 0.035, 0.01);
  const vC4R = new THREE.Vector3(0.16, 0.035, 0.01);
  const fdHoldL = new THREE.Vector3(0.25, -1, -0.15);
  const fdHoldR = new THREE.Vector3(-0.25, -1, -0.15);
  const pnHoldL = new THREE.Vector3(1, 0, 0);
  const pnHoldR = new THREE.Vector3(-1, 0, 0);
  const fdType = new THREE.Vector3(0, -0.5, -0.86);
  const pnType = new THREE.Vector3(0, -1, 0.15);
  const pTmp = new THREE.Vector3();

  function updateActionRig(dt, action, progress) {
    if (action !== fpActionType) {
      fpActionType = action;
      fpActionTime = 0;
      fpLastKey = -1;
      if (action === 'plant') fpC4.setDisplay('');
    }
    if (action) fpActionTime += dt;
    actionLower += ((action ? 1 : 0) - actionLower) * Math.min(1, dt * (action ? 9 : 7));

    const show = !!action && actionLower > 0.25;
    c4Rig.visible = show;
    sleeveL.visible = show;
    sleeveR.visible = show;
    if (!show) return;

    if (action === 'plant') {
      const p = Math.max(0, Math.min(1, progress));
      const rise = smooth01((fpActionTime - 0.12) / 0.35);
      const place = smooth01((p - 0.9) / 0.1);
      fpC4.group.visible = true;
      c4Rig.position.set(0.0, -0.52 + rise * 0.4 - place * 0.24, -0.37 - place * 0.12);
      c4Rig.rotation.set(1.0 - place * 0.45, 0, 0);

      placeHand(fpHandL, vC4L, fdHoldL, pnHoldL, 0.02);
      fpHandL.setCurl(0.75, 0.8, 0.85, 0.9, 0.5);

      const typing = smooth01((p - 0.3) / 0.05);
      if (typing <= 0) {
        placeHand(fpHandR, vC4R, fdHoldR, pnHoldR, 0.02);
        fpHandR.setCurl(0.75, 0.8, 0.85, 0.9, 0.5);
      } else {
        const tp = Math.max(0, Math.min(1, (p - 0.34) / 0.56));
        const idx = Math.min(KEY_SEQUENCE.length - 1, Math.floor(tp * KEY_SEQUENCE.length));
        const frac = tp * KEY_SEQUENCE.length - idx;
        const press = p > 0.34 && p < 0.9 ? bump01(frac, 0.25, 0.75) : 0;
        if (p > 0.34 && p < 0.9 && frac > 0.5 && idx !== fpLastKey) {
          fpLastKey = idx;
          fpC4.setDisplay('*'.repeat(idx + 1));
          soundEngine.playKeypadBeep?.(0);
        }
        const key = fpC4.keyPositions[KEY_SEQUENCE[idx]];
        pTmp.set(key.x + 0.026, key.y + 0.066 - press * 0.019, key.z + 0.086);
        if (typing < 1) {
          // Slide from holding the side to hovering over the pad
          pTmp.lerp(_fpV3.copy(vC4R), 1 - typing);
        }
        placeHand(fpHandR, pTmp, fdType, pnType, 0);
        fpHandR.setCurl(0.04, 1.3, 1.35, 1.4, 0.95);
      }
    } else {
      // Defusing: charge is on the floor, hands work just above the bottom of the screen
      fpC4.group.visible = false;
      const t = fpActionTime;
      c4Rig.position.set(0, -0.5 + smooth01(t / 0.35) * 0.16, -0.42);
      c4Rig.rotation.set(0.9, 0, 0);
      const w1 = Math.sin(t * 7.3) * 0.018;
      const w2 = Math.cos(t * 5.1) * 0.02;
      placeHand(fpHandL, pTmp.set(-0.1, 0.03, 0.02), fdHoldL, _fpV3.set(0.3, -1, 0), 0);
      fpHandL.setCurl(0.7, 0.75, 0.8, 0.85, 0.6);
      placeHand(fpHandR, pTmp.set(0.08 + w2, 0.04 + Math.abs(w1), 0.0 + w1), fdType, pnType, 0);
      fpHandR.setCurl(0.35, 1.0, 1.1, 1.15, 0.6);
    }
    c4Rig.updateMatrixWorld(true);
    placeSleeve(sleeveL, fpHandL, elbowL);
    placeSleeve(sleeveR, fpHandR, elbowR);
  }

  // Animation state
  let mixer = null;
  let activeActions = null;
  let kickBack = 0;
  let kickPitch = 0;
  let isReloading = false;
  let switchDrop = 0;
  let bobTime = 0;
  let flashTimer = 0;
  let swayX = 0;
  let swayY = 0;

  return {
    setWeapon(id, team = 'ct') {
      if (id !== currentWeapon) {
        buildMesh(id, team);
        switchDrop = 0.26;
      }
    },
    setVisible(v) {
      anchor.visible = v;
    },
    triggerFire(strength = 1) {
      if (activeActions?.fire) {
        activeActions.fire.reset().setLoop(THREE.LoopOnce, 1).play();
      }
      kickBack = Math.min(0.14, 0.065 * strength);
      kickPitch = Math.min(0.18, 0.08 * strength);
      if (currentWeapon !== 'knife' && currentWeapon !== 'hegrenade') {
        flashTimer = 0.05;
        flashMat.opacity = 0.95;
        flashMesh.rotation.z = Math.random() * Math.PI;
        flashMesh.scale.setScalar(0.8 + Math.random() * 0.7);
        flashLight.intensity = 4.5;
      }
    },
    triggerReload() {
      isReloading = true;
      if (activeActions?.reload) {
        activeActions.reload.reset().fadeIn(0.08).play();
      }
    },
    cancelReload() {
      isReloading = false;
      if (activeActions?.reload) {
        activeActions.reload.stop();
        if (activeActions.idle) activeActions.idle.reset().fadeIn(0.08).play();
      }
    },
    getReloadElapsed() {
      return activeActions?.reload ? activeActions.reload.time : null;
    },
    addSway(dx, dy) {
      swayX = Math.max(-0.025, Math.min(0.025, swayX - dx * 0.00035));
      swayY = Math.max(-0.025, Math.min(0.025, swayY + dy * 0.00035));
    },
    update(dt, {
      moving,
      speedRatio = 0,
      ads = false,
      isSniper = false,
      reloading = false,
      reloadPct = 0,
      grenadeCharge = 0,
      strafeInput = 0,
      landOffset = 0,
      action = null,
      actionProgress = 0,
    }) {
      updateActionRig(dt, action, actionProgress);

      // Hide model while zoomed inside AWP scope, or once it is fully lowered for planting/defusing
      anchor.visible = !(ads && isSniper) && actionLower < 0.92;

      if (mixer) {
        mixer.update(dt);
        if (activeActions?.reload && !reloading && isReloading) {
          isReloading = false;
          activeActions.reload.fadeOut(0.1);
          if (activeActions.idle) activeActions.idle.reset().fadeIn(0.1).play();
        }
      }

      if (moving) bobTime += dt * (7.2 + speedRatio * 5.2);
      else bobTime += dt * 1.4;

      const bobAmp = moving ? (ads ? 0.003 : 0.0125 * Math.min(1.2, speedRatio + 0.35)) : 0.0022;
      const bobX = Math.cos(bobTime) * bobAmp + strafeInput * -0.014;
      const bobY = Math.abs(Math.sin(bobTime)) * bobAmp * 1.4;

      // Smooth decay
      kickBack *= Math.exp(-dt * 18);
      kickPitch *= Math.exp(-dt * 16);
      switchDrop *= Math.exp(-dt * 11);
      swayX *= Math.exp(-dt * 10);
      swayY *= Math.exp(-dt * 10);

      if (flashTimer > 0) {
        flashTimer -= dt;
        if (flashTimer <= 0) {
          flashMat.opacity = 0;
          flashLight.intensity = 0;
        }
      }

      // Base hip vs ADS offset
      const targetX = ads ? 0.0 : 0.22;
      const targetY = ads ? -0.145 : -0.21;
      const targetZ = ads ? -0.26 : -0.34;

      // Grenade hold-back pullback while charging throw!
      const holdPullZ = grenadeCharge > 0 ? grenadeCharge * 0.16 : 0;
      const holdPullY = grenadeCharge > 0 ? grenadeCharge * 0.08 : 0;
      const holdPullX = grenadeCharge > 0 ? grenadeCharge * 0.05 : 0;
      const holdPitch = grenadeCharge > 0 ? grenadeCharge * 0.42 : 0;
      const holdWobble = grenadeCharge > 0.5 ? Math.sin(performance.now() * 0.028) * 0.004 * grenadeCharge : 0;

      let reloadY = 0;
      let reloadRoll = 0;
      if ((reloading || isReloading) && !activeActions?.reload) {
        const wave = Math.sin(reloadPct * Math.PI);
        reloadY = -wave * 0.19;
        reloadRoll = wave * 0.55;
        if (!reloading) isReloading = false;
      }

      const rotKickPitch = activeActions?.reload ? kickPitch * 0.25 : kickPitch;
      const posKickBack = activeActions?.reload ? kickBack * 0.2 : kickBack;

      anchor.position.x += (targetX + bobX + swayX + holdPullX + holdWobble - anchor.position.x) * Math.min(1, dt * 20);
      anchor.position.y += (targetY - bobY + swayY + reloadY + holdPullY - landOffset * 0.45 - switchDrop - actionLower * 0.42 - anchor.position.y) * Math.min(1, dt * 20);
      anchor.position.z += (targetZ + posKickBack + holdPullZ - anchor.position.z) * Math.min(1, dt * 22);

      gunRoot.rotation.x = rotKickPitch + holdPitch - actionLower * 0.9 + (reloading && !activeActions?.reload ? reloadRoll * 0.35 : 0);
      gunRoot.rotation.z = reloadRoll;
    },
    getMuzzleWorldPos(out = new THREE.Vector3()) {
      flashMesh.getWorldPosition(out);
      return out;
    },
  };
}
