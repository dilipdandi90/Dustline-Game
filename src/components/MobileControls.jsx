import { useRef, useState } from 'react';
import { Crosshair, RotateCw, ArrowUp, ChevronDown, Flame, Bomb } from 'lucide-react';

export function MobileControls({ engineRef, hud }) {
  const joyRef = useRef({ id: null, cx: 0, cy: 0 });
  const aimRef = useRef({ id: null, x: 0, y: 0 });
  const fireRef = useRef({ id: null, x: 0, y: 0 });
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [crouching, setCrouching] = useState(false);
  const [firing, setFiring] = useState(false);

  if (!hud || !hud.alive) return null;

  // --- Virtual Joystick (Left Thumb) ---
  const onJoyStart = (e) => {
    const t = e.changedTouches[0];
    if (!t || joyRef.current.id !== null) return;
    const rect = e.currentTarget.getBoundingClientRect();
    joyRef.current = {
      id: t.identifier,
      cx: rect.left + rect.width / 2,
      cy: rect.top + rect.height / 2,
      maxR: rect.width * 0.4,
    };
  };

  const onJoyMove = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== joyRef.current.id) continue;
      const dx = t.clientX - joyRef.current.cx;
      const dy = t.clientY - joyRef.current.cy;
      const dist = Math.hypot(dx, dy);
      const maxR = joyRef.current.maxR || 46;
      const clamped = Math.min(dist, maxR);
      const nx = dist > 0 ? (dx / dist) * clamped : 0;
      const ny = dist > 0 ? (dy / dist) * clamped : 0;
      setKnob({ x: nx, y: ny });
      engineRef.current?.setTouchMove(nx / maxR, ny / maxR);
    }
  };

  const onJoyEnd = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyRef.current.id) {
        joyRef.current.id = null;
        setKnob({ x: 0, y: 0 });
        engineRef.current?.setTouchMove(0, 0);
      }
    }
  };

  // --- Right-half Free Aim Swipe Pad ---
  const onAimStart = (e) => {
    const t = e.changedTouches[0];
    if (!t || aimRef.current.id !== null) return;
    aimRef.current = { id: t.identifier, x: t.clientX, y: t.clientY };
  };
  const onAimMove = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== aimRef.current.id) continue;
      const dx = t.clientX - aimRef.current.x;
      const dy = t.clientY - aimRef.current.y;
      aimRef.current.x = t.clientX;
      aimRef.current.y = t.clientY;
      engineRef.current?.addTouchLook(dx, dy);
    }
  };
  const onAimEnd = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === aimRef.current.id) aimRef.current.id = null;
    }
  };

  // --- Primary Fire Button (also allows drag-to-aim while spraying!) ---
  const onFireStart = (e) => {
    e.stopPropagation();
    const t = e.changedTouches[0];
    if (!t) return;
    fireRef.current = { id: t.identifier, x: t.clientX, y: t.clientY };
    setFiring(true);
    engineRef.current?.setTouchFire(true);
  };
  const onFireMove = (e) => {
    e.stopPropagation();
    for (const t of e.changedTouches) {
      if (t.identifier !== fireRef.current.id) continue;
      const dx = t.clientX - fireRef.current.x;
      const dy = t.clientY - fireRef.current.y;
      fireRef.current.x = t.clientX;
      fireRef.current.y = t.clientY;
      engineRef.current?.addTouchLook(dx, dy);
    }
  };
  const onFireEnd = (e) => {
    e.stopPropagation();
    for (const t of e.changedTouches) {
      if (t.identifier === fireRef.current.id) {
        fireRef.current.id = null;
        setFiring(false);
        engineRef.current?.setTouchFire(false);
      }
    }
  };

  const toggleCrouch = (e) => {
    e.stopPropagation();
    const next = !crouching;
    setCrouching(next);
    engineRef.current?.setTouchCrouch(next);
  };

  const weaponChoices = [
    { id: 'ak47', label: 'AK-47' },
    { id: 'shotgun', label: 'Shotgun' },
    { id: 'awp', label: 'Sniper' },
    { id: 'deagle', label: 'Deagle' },
    ...(hud.heCount > 0 ? [{ id: 'hegrenade', label: 'HE' }] : []),
  ];

  return (
    <div className="mobile-controls">
      {/* Free aim touch pad covering right half */}
      <div
        className="aim-touch-zone"
        onTouchStart={onAimStart}
        onTouchMove={onAimMove}
        onTouchEnd={onAimEnd}
        onTouchCancel={onAimEnd}
      />

      {/* Left Virtual Joystick */}
      <div
        className="joystick-zone"
        onTouchStart={onJoyStart}
        onTouchMove={onJoyMove}
        onTouchEnd={onJoyEnd}
        onTouchCancel={onJoyEnd}
      >
        <div className="joystick-base">
          <div
            className="joystick-knob"
            style={{
              transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
            }}
          />
        </div>
      </div>

      {/* Contextual Plant / Defuse Hold Button */}
      {hud.useAction && (
        <button
          className="mobile-use-btn"
          onTouchStart={(e) => { e.stopPropagation(); engineRef.current?.setTouchUse(true); }}
          onTouchEnd={(e) => { e.stopPropagation(); engineRef.current?.setTouchUse(false); }}
          onTouchCancel={() => engineRef.current?.setTouchUse(false)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Bomb size={15} />
            {hud.useAction.type === 'plant' ? 'Plant' : 'Defuse'}
          </span>
        </button>
      )}

      {/* Center/Safe Weapon Switcher Strip */}
      <div className="mobile-weapon-strip">
        {weaponChoices.map((s) => (
          <button
            key={s.id}
            className={`m-slot-btn ${hud.weaponId === s.id ? 'active' : ''}`}
            onTouchStart={(e) => { e.stopPropagation(); engineRef.current?.selectWeapon(s.id); }}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Right Action Cluster (3x3 grid with generous gaps) */}
      <div className="mobile-actions">
        <button
          className="m-btn"
          style={{ gridColumn: 2, gridRow: 1 }}
          onTouchStart={(e) => { e.stopPropagation(); engineRef.current?.startReload(); }}
          aria-label="Reload"
        >
          <RotateCw size={18} />
        </button>

        <button
          className="m-btn"
          style={{ gridColumn: 3, gridRow: 1 }}
          onTouchStart={(e) => { e.stopPropagation(); engineRef.current?.triggerJump(); }}
          aria-label="Jump"
        >
          <ArrowUp size={20} />
        </button>

        <button
          className={`m-btn ${hud.adsLevel > 0 ? 'active' : ''}`}
          style={{ gridColumn: 1, gridRow: 2 }}
          onTouchStart={(e) => { e.stopPropagation(); engineRef.current?.toggleAds(); }}
          aria-label="Aim / Scope"
        >
          <Crosshair size={19} />
        </button>

        <button
          className={`m-btn ${crouching ? 'active' : ''}`}
          style={{ gridColumn: 1, gridRow: 3 }}
          onTouchStart={toggleCrouch}
          aria-label="Crouch"
        >
          <ChevronDown size={22} />
        </button>

        <button
          className={`m-btn m-btn-fire ${firing ? 'active' : ''}`}
          onTouchStart={onFireStart}
          onTouchMove={onFireMove}
          onTouchEnd={onFireEnd}
          onTouchCancel={onFireEnd}
          aria-label="Fire"
        >
          <Flame size={30} />
        </button>
      </div>
    </div>
  );
}
