import * as THREE from 'three';

function makeCanvas(w = 256, h = 256) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext('2d') };
}

function addNoise(ctx, w, h, amount = 18, seed = 1) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let s = seed * 16807 % 2147483647;
  const step = w >= 512 ? 2 : 1;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      s = (s * 48271) % 2147483647;
      const n = ((s / 2147483647) - 0.5) * amount * 2;
      for (let dy = 0; dy < step; dy++) {
        const row = (y + dy) * w;
        for (let dx = 0; dx < step; dx++) {
          const i = (row + x + dx) * 4;
          d[i] = Math.max(0, Math.min(255, d[i] + n));
          d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
          d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

function wrapTex(canvas, rx = 1, ry = 1, srgb = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createMaterialLibrary() {
  const libs = {};

  // 1. Sandstone block wall (Dust II iconic weathered stone)
  {
    const { canvas, ctx } = makeCanvas(512, 512);
    const { canvas: bumpC, ctx: bCtx } = makeCanvas(512, 512);
    ctx.fillStyle = '#c8aa80';
    ctx.fillRect(0, 0, 512, 512);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, 512, 512);

    const rows = 8;
    const rh = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      const cols = 4;
      const cw = 512 / cols;
      const offset = (r % 2) * (cw / 2);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + offset;
        const shade = ((r * 13 + c * 29) % 24) - 12;
        ctx.fillStyle = `rgb(${202 + shade}, ${172 + shade}, ${128 + shade})`;
        ctx.fillRect(x + 3, y + 3, cw - 6, rh - 6);
        bCtx.fillStyle = `rgb(${155 + shade}, ${155 + shade}, ${155 + shade})`;
        bCtx.fillRect(x + 4, y + 4, cw - 8, rh - 8);
      }
      // Mortar line
      ctx.fillStyle = 'rgba(110,88,60,0.45)';
      ctx.fillRect(0, y, 512, 4);
      bCtx.fillStyle = '#383838';
      bCtx.fillRect(0, y, 512, 4);
    }
    // Lower dust grime gradient
    const g = ctx.createLinearGradient(0, 320, 0, 512);
    g.addColorStop(0, 'rgba(120,90,55,0)');
    g.addColorStop(1, 'rgba(95,72,46,0.38)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 320, 512, 192);
    addNoise(ctx, 512, 512, 15, 11);

    libs.sandstone = {
      map: wrapTex(canvas, 1, 1),
      bumpMap: wrapTex(bumpC, 1, 1, false),
      bumpScale: 0.08,
      roughness: 0.9,
      metalness: 0.02,
    };
  }

  // 2. Warm Stucco plaster wall (Mirage/Dust buildings)
  {
    const { canvas, ctx } = makeCanvas(512, 512);
    ctx.fillStyle = '#d7c29f';
    ctx.fillRect(0, 0, 512, 512);
    // Subtle plaster patches
    for (let i = 0; i < 45; i++) {
      const px = (i * 97) % 512;
      const py = (i * 151) % 512;
      const pr = 30 + (i % 5) * 18;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(182,148,104,0.14)' : 'rgba(235,222,198,0.14)';
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    // Horizontal lower wainscot band
    ctx.fillStyle = '#b4946a';
    ctx.fillRect(0, 370, 512, 142);
    ctx.fillStyle = '#8b6f4a';
    ctx.fillRect(0, 366, 512, 8);
    // Subtle hairline crack
    ctx.strokeStyle = 'rgba(100,78,52,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(140, 210);
    ctx.lineTo(155, 255);
    ctx.lineTo(148, 290);
    ctx.lineTo(168, 330);
    ctx.stroke();
    addNoise(ctx, 512, 512, 14, 23);

    libs.stucco = {
      map: wrapTex(canvas, 1, 1),
      roughness: 0.92,
      metalness: 0.02,
    };
  }

  // 3. Desert Sand & Packed Cobblestone Ground
  {
    const { canvas, ctx } = makeCanvas(512, 512);
    const { canvas: bumpC, ctx: bCtx } = makeCanvas(512, 512);
    ctx.fillStyle = '#c5a578';
    ctx.fillRect(0, 0, 512, 512);
    bCtx.fillStyle = '#787878';
    bCtx.fillRect(0, 0, 512, 512);
    // Wind-blown sand variation & worn tiles
    for (let y = 0; y < 512; y += 64) {
      for (let x = 0; x < 512; x += 64) {
        const s = ((x * 7 + y * 13) % 20) - 10;
        ctx.fillStyle = `rgb(${198 + s}, ${167 + s}, ${122 + s})`;
        ctx.fillRect(x + 2, y + 2, 60, 60);
        bCtx.fillStyle = `rgb(${135 + s}, ${135 + s}, ${135 + s})`;
        bCtx.fillRect(x + 2, y + 2, 60, 60);
      }
    }
    // Dust streaks
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(218,192,148,0.18)' : 'rgba(155,126,88,0.15)';
      ctx.fillRect((i * 83) % 512, (i * 47) % 512, 70 + (i % 60), 10 + (i % 16));
    }
    addNoise(ctx, 512, 512, 17, 37);

    libs.ground = {
      map: wrapTex(canvas, 18, 18),
      bumpMap: wrapTex(bumpC, 18, 18, false),
      bumpScale: 0.06,
      roughness: 0.96,
      metalness: 0.01,
    };
  }

  // 4. Concrete (Platforms, Tunnels)
  {
    const { canvas, ctx } = makeCanvas(512, 512);
    ctx.fillStyle = '#9b958b';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(60,56,52,0.45)';
    ctx.lineWidth = 4;
    for (let i = 0; i <= 512; i += 128) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
    }
    addNoise(ctx, 512, 512, 18, 41);

    libs.concrete = {
      map: wrapTex(canvas, 1, 1),
      roughness: 0.88,
      metalness: 0.04,
    };
  }

  // 5. Trim / Parapet Stone
  {
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.fillStyle = '#9c7c56';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#7e6240';
    ctx.fillRect(0, 180, 256, 76);
    addNoise(ctx, 256, 256, 12, 59);
    libs.trim = {
      map: wrapTex(canvas, 2, 1),
      roughness: 0.88,
      metalness: 0.03,
    };
  }

  // 6. Tactical Wooden Crate
  {
    const { canvas, ctx } = makeCanvas(256, 256);
    ctx.fillStyle = '#9e703f';
    ctx.fillRect(0, 0, 256, 256);
    // Horizontal planks
    for (let y = 0; y < 256; y += 32) {
      const s = ((y * 5) % 16) - 8;
      ctx.fillStyle = `rgb(${156 + s}, ${112 + s}, ${64 + s})`;
      ctx.fillRect(16, y + 2, 224, 28);
    }
    // Outer frame + diagonal brace
    ctx.strokeStyle = '#6f4a24';
    ctx.lineWidth = 18;
    ctx.strokeRect(9, 9, 238, 238);
    ctx.beginPath();
    ctx.moveTo(20, 20); ctx.lineTo(236, 236);
    ctx.moveTo(236, 20); ctx.lineTo(20, 236);
    ctx.strokeStyle = '#7b5329';
    ctx.lineWidth = 14;
    ctx.stroke();
    // Metal corner brackets & rivets
    ctx.fillStyle = '#3f444a';
    [[0, 0], [234, 0], [0, 234], [234, 234]].forEach(([x, y]) => {
      ctx.fillRect(x, y, 22, 22);
    });
    // Stencil mark
    ctx.fillStyle = 'rgba(35,28,20,0.65)';
    ctx.font = 'bold 28px monospace';
    ctx.fillText('SUP-04', 76, 138);
    addNoise(ctx, 256, 256, 12, 71);

    libs.crate = {
      map: wrapTex(canvas, 1, 1),
      roughness: 0.84,
      metalness: 0.08,
    };
  }

  // 7. Heavy Metal Double Door
  {
    const { canvas, ctx } = makeCanvas(256, 512);
    ctx.fillStyle = '#4e585f';
    ctx.fillRect(0, 0, 256, 512);
    // Steel panels
    ctx.strokeStyle = '#2d353a';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 236, 492);
    ctx.strokeRect(26, 32, 204, 206);
    ctx.strokeRect(26, 268, 204, 206);
    // Rivets
    ctx.fillStyle = '#7a868e';
    for (let y = 24; y < 500; y += 44) {
      ctx.beginPath(); ctx.arc(18, y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(238, y, 3, 0, Math.PI * 2); ctx.fill();
    }
    // Slight desert rust bottom
    const g = ctx.createLinearGradient(0, 380, 0, 512);
    g.addColorStop(0, 'rgba(130,85,48,0)');
    g.addColorStop(1, 'rgba(110,65,32,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 380, 256, 132);
    addNoise(ctx, 256, 512, 10, 83);

    libs.metalDoor = {
      map: wrapTex(canvas, 1, 1),
      roughness: 0.55,
      metalness: 0.58,
    };
  }

  // 8. Corrugated Roof
  {
    const { canvas, ctx } = makeCanvas(256, 256);
    for (let x = 0; x < 256; x += 16) {
      ctx.fillStyle = (x / 16) % 2 === 0 ? '#697075' : '#4f555a';
      ctx.fillRect(x, 0, 16, 256);
    }
    ctx.fillStyle = 'rgba(145,86,44,0.22)';
    ctx.fillRect(0, 0, 256, 90);
    addNoise(ctx, 256, 256, 14, 97);
    libs.corrugated = {
      map: wrapTex(canvas, 2, 2),
      roughness: 0.62,
      metalness: 0.52,
    };
  }

  // 9. Sandbag woven texture
  {
    const { canvas, ctx } = makeCanvas(256, 128);
    ctx.fillStyle = '#b49b72';
    ctx.fillRect(0, 0, 256, 128);
    for (let r = 0; r < 4; r++) {
      const y = r * 32;
      const off = (r % 2) * 32;
      for (let c = -1; c < 5; c++) {
        const x = c * 64 + off;
        ctx.fillStyle = (r + c) % 2 ? '#bfa67d' : '#a99068';
        ctx.beginPath();
        ctx.roundRect(x + 2, y + 3, 60, 26, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(70,56,38,0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    addNoise(ctx, 256, 128, 12, 101);
    libs.sandbag = {
      map: wrapTex(canvas, 2, 1),
      roughness: 0.96,
      metalness: 0.0,
    };
  }

  // Solid/utility materials
  libs.rust = { color: 0x5c3e2c, roughness: 0.72, metalness: 0.55 };
  libs.oliveMetal = { color: 0x4b533b, roughness: 0.6, metalness: 0.42 };
  libs.canvas = { color: 0x8b8164, roughness: 0.95, metalness: 0.02 };
  libs.barrelRed = { color: 0xa63228, roughness: 0.45, metalness: 0.55 };
  libs.barrelBlue = { color: 0x26547c, roughness: 0.45, metalness: 0.55 };

  // Convert descriptors into Three.js MeshStandardMaterials
  const materials = {};
  for (const [k, def] of Object.entries(libs)) {
    materials[k] = new THREE.MeshStandardMaterial(def);
  }
  return materials;
}

export function createBombSiteDecal(label = 'A') {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.85)';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.arc(256, 256, 210, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([28, 18]);
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(256, 256, 174, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = 'rgba(220, 38, 38, 0.88)';
  ctx.font = '700 260px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 268);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSignTexture(text = 'A →') {
  const { canvas, ctx } = makeCanvas(256, 96);
  ctx.fillStyle = '#2c2823';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#d4a359';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = '#ef4444';
  ctx.font = '700 48px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSkyTexture() {
  const { canvas, ctx } = makeCanvas(64, 512);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.0, '#1e508f');
  g.addColorStop(0.32, '#4e89c7');
  g.addColorStop(0.56, '#b7d4ea');
  g.addColorStop(0.70, '#eed9be');
  g.addColorStop(1.0, '#d8b68c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
