import * as THREE from 'three';

// Builds a real-world desert daylight IBL environment map via PMREMGenerator
// so all PBR metals (guns, chrome slides, scopes, truck rims, barrels, doors)
// reflect realistic warm sun + cool blue sky bounce instead of looking flat/black.
export function createDesertEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  // Warm-to-cool sky dome sphere
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.0, '#1f5392'); // deep zenith blue
  g.addColorStop(0.32, '#629fd4'); // bright mid sky
  g.addColorStop(0.49, '#f0e0c6'); // sunlit horizon haze
  g.addColorStop(0.55, '#c4a173'); // warm desert ground bounce
  g.addColorStop(1.0, '#7c6244'); // shaded sand floor
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  // Bright sun highlight disk for realistic metallic specular glints
  const sunGrad = ctx.createRadialGradient(188, 36, 2, 188, 36, 24);
  sunGrad.addColorStop(0.0, 'rgba(255, 248, 224, 1.0)');
  sunGrad.addColorStop(0.35, 'rgba(255, 232, 185, 0.65)');
  sunGrad.addColorStop(1.0, 'rgba(255, 220, 160, 0.0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(160, 10, 56, 56);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;

  const envGeo = new THREE.SphereGeometry(20, 24, 16);
  const envMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(envGeo, envMat));

  // Subtle overhead studio bounce card so weapon tops always catch crisp highlights
  const bounce = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({ color: 0xfff5e4, side: THREE.DoubleSide })
  );
  bounce.position.set(4, 10, 6);
  bounce.lookAt(0, 0, 0);
  envScene.add(bounce);

  const rt = pmrem.fromScene(envScene, 0.035);
  tex.dispose();
  envGeo.dispose();
  envMat.dispose();
  pmrem.dispose();
  return rt.texture;
}
