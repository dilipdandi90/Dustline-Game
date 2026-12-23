import { Play, LogOut, Settings, Volume2, VolumeX } from 'lucide-react';

export function PauseMenu({
  settings,
  difficulty,
  onChangeDifficulty,
  touchMode,
  muted,
  volume,
  onUpdateSettings,
  onToggleTouchMode,
  onToggleMute,
  onVolumeChange,
  onResume,
  onLeave,
}) {
  return (
    <div className="modal-overlay" onClick={onResume}>
      <div className="glass modal-card" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">
            <Settings size={21} color="#f59e0b" />
            Paused & Settings
          </h2>
        </div>

        {onChangeDifficulty && (
          <div>
            <span className="field-label">Bot Level</span>
            <div className="seg-group seg-3">
              {[
                { id: 'easy', label: 'Easy' },
                { id: 'medium', label: 'Medium' },
                { id: 'expert', label: 'Expert' },
              ].map((d) => (
                <button
                  key={d.id}
                  className={`seg-btn ${difficulty === d.id ? 'active' : ''}`}
                  onClick={() => onChangeDifficulty(d.id)}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="slider-row">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14.5 }}>
            <span>Mouse Sensitivity</span>
            <span style={{ color: '#f59e0b', fontWeight: 600 }}>
              {settings.mouseSens.toFixed(2)} ({settings.mouseSens < 0.7 ? 'Low' : settings.mouseSens > 1.5 ? 'Fast' : 'Balanced'})
            </span>
          </div>
          <input
            type="range"
            min="0.2"
            max="3.0"
            step="0.05"
            value={settings.mouseSens}
            onChange={(e) => onUpdateSettings({ mouseSens: Number(e.target.value) })}
          />
        </div>

        <div className="slider-row">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14.5 }}>
            <span>Mobile Touch Sensitivity</span>
            <span style={{ color: '#f59e0b', fontWeight: 600 }}>
              {settings.touchSens.toFixed(2)} ({settings.touchSens < 0.7 ? 'Low' : settings.touchSens > 1.6 ? 'Fast' : 'Balanced'})
            </span>
          </div>
          <input
            type="range"
            min="0.2"
            max="3.0"
            step="0.05"
            value={settings.touchSens}
            onChange={(e) => onUpdateSettings({ touchSens: Number(e.target.value) })}
          />
        </div>

        <div className="slider-row">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14.5 }}>
            <span>Master Volume</span>
            <button className="btn-ghost" style={{ padding: '5px 11px', fontSize: 13 }} onClick={onToggleMute}>
              {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              {muted ? 'Muted' : `${Math.round(volume * 100)}%`}
            </button>
          </div>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
          />
        </div>

        <div>
          <span className="field-label">Graphics Quality</span>
          <div className="seg-group">
            <button className={`seg-btn ${settings.quality === 'high' ? 'active' : ''}`} onClick={() => onUpdateSettings({ quality: 'high' })}>
              High (Shadows)
            </button>
            <button className={`seg-btn ${settings.quality === 'low' ? 'active' : ''}`} onClick={() => onUpdateSettings({ quality: 'low' })}>
              Performance
            </button>
          </div>
        </div>

        <div>
          <span className="field-label">Controls Mode</span>
          <div className="seg-group">
            <button className={`seg-btn ${!touchMode ? 'active' : ''}`} onClick={() => touchMode && onToggleTouchMode()}>
              Keyboard / Mouse
            </button>
            <button className={`seg-btn ${touchMode ? 'active' : ''}`} onClick={() => !touchMode && onToggleTouchMode()}>
              Mobile Touch
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <button className="btn-primary" onClick={onResume}>
            <Play size={17} fill="currentColor" /> Resume
          </button>
          <button className="btn-ghost" onClick={onLeave}>
            <LogOut size={16} /> Leave Match
          </button>
        </div>
      </div>
    </div>
  );
}
