import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Detailed C4 charge: four taped explosive blocks, control unit with LCD + 12-key pad, wires and LED.
// Local frame: sits on the ground at y=0, long side along X, keypad facing +Y, screen toward -Z.
export function createC4Model({ withLight = false } = {}) {
  const group = new THREE.Group();
  group.name = 'C4';

  const brickMat = new THREE.MeshStandardMaterial({ color: 0x77714a, roughness: 0.86, metalness: 0.02 });
  const wrapMat = new THREE.MeshStandardMaterial({ color: 0x5d5a3b, roughness: 0.9 });
  const tapeMat = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.55, metalness: 0.05 });
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.48, metalness: 0.35 });
  const keyMat = new THREE.MeshStandardMaterial({ color: 0xa3a8ae, roughness: 0.42, metalness: 0.4 });
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x450a0a });

  for (let i = 0; i < 4; i++) {
    const brick = new THREE.Mesh(new RoundedBoxGeometry(0.068, 0.05, 0.2, 2, 0.007), i % 2 ? wrapMat : brickMat);
    brick.position.set(-0.105 + i * 0.07, 0.025, 0);
    brick.castShadow = true;
    group.add(brick);
  }
  for (const tz of [-0.066, 0.066]) {
    const band = new THREE.Mesh(new RoundedBoxGeometry(0.29, 0.056, 0.024, 1, 0.004), tapeMat);
    band.position.set(0, 0.026, tz);
    group.add(band);
  }

  // Control unit
  const unit = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.032, 0.115, 2, 0.006), boxMat);
  unit.position.set(0, 0.068, 0);
  unit.castShadow = true;
  group.add(unit);

  // LCD screen (canvas texture so we can type into it)
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 40;
  const ctx = canvas.getContext('2d');
  const screenTex = new THREE.CanvasTexture(canvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  let lastText = null;
  function setDisplay(text) {
    if (text === lastText) return;
    lastText = text;
    ctx.fillStyle = '#132313';
    ctx.fillRect(0, 0, 128, 40);
    ctx.fillStyle = '#7dff8a';
    ctx.font = 'bold 26px monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 8, 21);
    screenTex.needsUpdate = true;
  }
  setDisplay('');
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.1, 0.03),
    new THREE.MeshBasicMaterial({ map: screenTex })
  );
  screen.rotation.x = -Math.PI / 2;
  screen.position.set(-0.005, 0.0864, -0.032);
  group.add(screen);
  const bezel = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.004, 0.04, 1, 0.0015), tapeMat);
  bezel.position.set(-0.005, 0.0838, -0.032);
  group.add(bezel);

  // 3x4 keypad
  const keyPositions = [];
  const keyGeo = new RoundedBoxGeometry(0.018, 0.006, 0.012, 1, 0.002);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const k = new THREE.Mesh(keyGeo, keyMat);
      const kx = -0.028 + col * 0.024;
      const kz = 0.0 + row * 0.016;
      k.position.set(kx, 0.0855, kz);
      group.add(k);
      keyPositions.push(new THREE.Vector3(kx, 0.089, kz));
    }
  }

  // Arming LED
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), ledMat);
  led.position.set(0.058, 0.086, -0.036);
  group.add(led);

  // Wires running from the control unit into the blocks
  const wireCols = [0xc81e1e, 0xd9a400, 0x1e4fc8, 0x1b1b1b];
  wireCols.forEach((col, i) => {
    const x0 = 0.074;
    const z0 = -0.03 + i * 0.022;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x0, 0.068, z0),
      new THREE.Vector3(x0 + 0.03, 0.07 - i * 0.004, z0 + 0.01),
      new THREE.Vector3(x0 + 0.05, 0.045, z0 + 0.02),
      new THREE.Vector3(0.06 + i * 0.012, 0.052, 0.09),
    ]);
    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 10, 0.0032, 5, false),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 })
    );
    group.add(wire);
  });
  // Detonator cap + battery
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 8), keyMat);
  cap.rotation.z = Math.PI / 2;
  cap.position.set(-0.115, 0.058, 0.07);
  group.add(cap);
  const battery = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.022, 0.05, 1, 0.004), new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.5 }));
  battery.position.set(-0.095, 0.064, -0.04);
  group.add(battery);

  let light = null;
  if (withLight) {
    light = new THREE.PointLight(0xef4444, 0, 8);
    light.position.set(0, 0.3, 0);
    group.add(light);
  }

  return {
    group,
    ledMat,
    light,
    keyPositions,
    setDisplay,
    dispose() {
      screenTex.dispose();
    },
  };
}
