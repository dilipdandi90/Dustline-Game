import { useEffect, useRef } from 'react';
import { MAP_BOXES, MAP_SIZE, BOMB_SITES } from '../../shared/mapData.js';

export function Radar({ localPos, team, players = [], bomb }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    const scale = size / MAP_SIZE;
    const toX = (wx) => size / 2 + wx * scale;
    const toY = (wz) => size / 2 + wz * scale;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0e1620';
    ctx.fillRect(0, 0, size, size);

    // Subtle grid
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const p = (size / 4) * i;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
    }

    // Map geometry
    for (const b of MAP_BOXES) {
      if (b.kind === 'roof' || b.kind === 'trim' || b.kind === 'barrel') continue;
      ctx.fillStyle =
        b.kind === 'platform' || b.kind === 'step'
          ? 'rgba(148,163,184,0.22)'
          : b.kind === 'crate'
            ? 'rgba(180,126,64,0.72)'
            : b.kind === 'vehicle'
              ? 'rgba(92,107,74,0.85)'
              : 'rgba(203,180,145,0.52)';
      ctx.fillRect(toX(b.x - b.w / 2), toY(b.z - b.d / 2), Math.max(1.5, b.w * scale), Math.max(1.5, b.d * scale));
    }

    // Bomb site markers
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const site of Object.values(BOMB_SITES)) {
      ctx.fillStyle = 'rgba(239,68,68,0.25)';
      ctx.beginPath();
      ctx.arc(toX(site.x), toY(site.z), site.radius * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fca5a5';
      ctx.fillText(site.id, toX(site.x), toY(site.z));
    }

    // Bomb icon if planted/dropped
    if (bomb && (bomb.state === 'planted' || bomb.state === 'dropped')) {
      ctx.fillStyle = bomb.state === 'planted' ? '#ef4444' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(toX(bomb.x), toY(bomb.z), 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Teammates (and enemies only very close when alive)
    for (const p of players) {
      if (!p.alive || p.isLocal) continue;
      if (p.team !== team) {
        const dist = localPos ? Math.hypot(p.x - localPos.x, p.z - localPos.z) : 999;
        if (dist > 14) continue;
        ctx.fillStyle = '#ef4444';
      } else {
        ctx.fillStyle = team === 'ct' ? '#38bdf8' : '#f59e0b';
      }
      ctx.beginPath();
      ctx.arc(toX(p.x), toY(p.z), 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Local player arrow & FOV cone
    if (localPos) {
      const lx = toX(localPos.x);
      const ly = toY(localPos.z);
      const dirX = -Math.sin(localPos.yaw);
      const dirZ = -Math.cos(localPos.yaw);
      const angle = Math.atan2(dirZ, dirX);

      ctx.fillStyle = 'rgba(74, 222, 128, 0.2)';
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.arc(lx, ly, 18, angle - 0.55, angle + 0.55);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(lx, ly, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#090d12';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }, [localPos, team, players, bomb]);

  return (
    <div className="radar-wrap">
      <canvas ref={canvasRef} width={132} height={132} style={{ display: 'block' }} />
    </div>
  );
}
