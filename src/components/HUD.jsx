import { Pause, ShoppingCart, Trophy, Volume2, VolumeX, Smartphone } from 'lucide-react';
import { Radar } from './Radar.jsx';
import { WEAPONS } from '../../shared/weapons.js';

function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

const HealthGlyph = () => (
  <svg viewBox="0 0 20 20" className="hx-glyph" aria-hidden="true">
    <path d="M7 1h6v6h6v6h-6v6H7v-6H1V7h6z" fill="currentColor" />
  </svg>
);

const ArmorGlyph = () => (
  <svg viewBox="0 0 20 20" className="hx-glyph" aria-hidden="true">
    <path d="M10 1l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V4z" fill="currentColor" />
  </svg>
);

const C4Glyph = ({ className = '' }) => (
  <svg viewBox="0 0 28 18" className={`hx-c4 ${className}`} aria-hidden="true">
    <rect x="1" y="5" width="26" height="12" rx="1.5" fill="currentColor" />
    <rect x="8" y="1" width="12" height="5" rx="1" fill="currentColor" />
    <rect x="5" y="8" width="2" height="6" fill="#000" opacity="0.45" />
    <rect x="11" y="8" width="2" height="6" fill="#000" opacity="0.45" />
    <rect x="17" y="8" width="2" height="6" fill="#000" opacity="0.45" />
  </svg>
);

export function HUD({
  hud,
  touchMode,
  muted,
  onToggleMute,
  onOpenPause,
  onOpenBuy,
  onOpenScoreboard,
  onToggleTouchMode,
}) {
  if (!hud) return null;

  const isScoped = hud.adsLevel > 0 && hud.isSniper;
  const chGap = Math.max(4, Math.min(26, 6 + (hud.spread || 0) * 280));
  const chLen = 8;
  const bombPlanted = hud.bomb?.state === 'planted';
  const clockVal = hud.phase === 'buy' ? hud.phaseTimer : hud.roundTimer;
  const ctTeamDots = Math.max(1, Math.min(5, hud.players.filter((p) => p.team === 'ct').length));
  const tTeamDots = Math.max(1, Math.min(5, hud.players.filter((p) => p.team === 't').length));
  const inPlantZone = hud.useAction?.type === 'plant';
  const showUseBar = hud.useAction && hud.useProgress > 0;

  return (
    <div className={`hud-layer ${touchMode ? 'touch-mode' : ''}`}>
      {hud.damageFlash > 0.02 && (
        <div className="damage-vignette" style={{ opacity: Math.min(1, hud.damageFlash) }} />
      )}

      {isScoped && (
        <div className="sniper-scope">
          <div className="scope-h" />
          <div className="scope-v" />
        </div>
      )}

      {hud.alive && !isScoped && (
        <div className="crosshair">
          <div className="ch-line" style={{ width: chLen, height: 2, left: -chGap - chLen, top: -1 }} />
          <div className="ch-line" style={{ width: chLen, height: 2, left: chGap, top: -1 }} />
          <div className="ch-line" style={{ width: 2, height: chLen, left: -1, top: -chGap - chLen }} />
          <div className="ch-line" style={{ width: 2, height: chLen, left: -1, top: chGap }} />
        </div>
      )}

      {hud.hitmarker > 0.01 && (
        <svg className="hitmarker" viewBox="0 0 24 24">
          <g stroke={hud.hitmarkerHead ? '#e05a4a' : '#ffffff'} strokeWidth="2" strokeLinecap="round">
            <line x1="4" y1="4" x2="8" y2="8" />
            <line x1="20" y1="4" x2="16" y2="8" />
            <line x1="4" y1="20" x2="8" y2="16" />
            <line x1="20" y1="20" x2="16" y2="16" />
          </g>
        </svg>
      )}

      <div className="hud-top">
        <Radar localPos={hud.localPos} team={hud.team} players={hud.players} bomb={hud.bomb} />

        <div className="score-strip">
          <div className="score-team ct">
            <span className="num">{hud.score.ct}</span>
            <div className="alive-dots">
              {Array.from({ length: ctTeamDots }).map((_, i) => (
                <span key={i} className={`alive-dot ct ${i >= hud.ctAlive ? 'dead' : ''}`} />
              ))}
            </div>
          </div>
          <div className="timer-box">
            {bombPlanted ? (
              <C4Glyph className="planted" />
            ) : (
              <span className={`timer-val ${clockVal < 10 && hud.phase === 'live' ? 'urgent' : ''}`}>
                {formatClock(clockVal)}
              </span>
            )}
          </div>
          <div className="score-team t">
            <span className="num">{hud.score.t}</span>
            <div className="alive-dots">
              {Array.from({ length: tTeamDots }).map((_, i) => (
                <span key={i} className={`alive-dot t ${i >= hud.tAlive ? 'dead' : ''}`} />
              ))}
            </div>
          </div>
        </div>

        <div className="hud-top-right">
          {touchMode && (
            <div className="hud-icon-row">
              <button className="hud-icon-btn" onClick={onOpenBuy} aria-label="Buy">
                <ShoppingCart size={16} />
              </button>
              <button className="hud-icon-btn" onClick={onOpenScoreboard} aria-label="Scores">
                <Trophy size={16} />
              </button>
              <button className="hud-icon-btn" onClick={onToggleTouchMode} aria-label="Touch controls">
                <Smartphone size={16} />
              </button>
              <button className="hud-icon-btn" onClick={onToggleMute} aria-label="Sound">
                {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
              <button className="hud-icon-btn" onClick={onOpenPause} aria-label="Pause">
                <Pause size={16} />
              </button>
            </div>
          )}

          <div className="kill-feed">
            {hud.killFeed?.map((k) => (
              <div key={k.id} className="kill-entry">
                <span className={k.killerTeam === 'ct' ? 'kf-ct' : 'kf-t'}>{k.killerName.replace(' [BOT]', '')}</span>
                <span className="kf-weapon">{WEAPONS[k.weapon]?.shortName || k.weapon}</span>
                {k.headshot && <span className="kf-hs">HS</span>}
                <span className={k.victimTeam === 'ct' ? 'kf-ct' : 'kf-t'}>{k.victimName.replace(' [BOT]', '')}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {hud.roundBanner && !hud.matchResult && (
        <div className="center-banner">
          {hud.roundBanner.notice ? (
            <h2 className="notice">{hud.roundBanner.notice}</h2>
          ) : (
            <h2 className={hud.roundBanner.winner === 'ct' ? 'win-ct' : 'win-t'}>
              {hud.roundBanner.winner === 'ct' ? 'Counter-Terrorists Win' : 'Terrorists Win'}
            </h2>
          )}
        </div>
      )}

      {!hud.alive && !hud.matchResult && hud.mode === 'tdm' && (
        <div className="respawn-count">{Math.ceil(hud.respawnIn)}</div>
      )}

      {showUseBar && (
        <div className="use-bar">
          <div className="use-bar-fill" style={{ width: `${Math.round(hud.useProgress * 100)}%` }} />
        </div>
      )}

      {hud.grenadeCharging && hud.alive && (
        <div className="use-bar thin">
          <div className="use-bar-fill" style={{ width: `${Math.round((hud.grenadeCharge || 0) * 100)}%` }} />
        </div>
      )}

      <div className="hud-bottom">
        <div className="vitals-card">
          <div className={`vital-item ${hud.hp <= 25 ? 'low' : ''}`}>
            <HealthGlyph />
            <span>{hud.hp}</span>
          </div>
          <div className="vital-item">
            <ArmorGlyph />
            <span>{hud.armor}</span>
          </div>
          {hud.hasBomb && <C4Glyph className={inPlantZone ? 'zone' : ''} />}
        </div>

        <div className="ammo-card">
          <div className="money-val">$ {hud.money}</div>
          {hud.mag >= 0 && (
            <div className="ammo-nums">
              {hud.mag}
              {hud.reserve >= 0 && <span className="sep">|</span>}
              {hud.reserve >= 0 && <span>{hud.reserve}</span>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
