import { useState } from 'react';
import { Copy, Check, LogOut, Play, Shield, Flame, Crown, Wifi } from 'lucide-react';

export function MultiplayerLobby({
  room,
  myId,
  lanInfo,
  onSwitchTeam,
  onUpdateSettings,
  onStartGame,
  onLeaveRoom,
}) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const isHost = room.hostId === myId;
  const ctPlayers = room.players.filter((p) => p.team === 'ct');
  const tPlayers = room.players.filter((p) => p.team === 't');

  const copyCode = () => {
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1600);
  };

  const copyUrl = () => {
    if (!lanInfo?.primaryUrl) return;
    navigator.clipboard?.writeText(lanInfo.primaryUrl).catch(() => {});
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1600);
  };

  return (
    <div className="menu-backdrop">
      <div className="menu-shell" style={{ maxWidth: 820 }}>
        <div className="glass menu-card">
          <div className="card-header" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="card-title" style={{ fontSize: 22 }}>
                <Wifi size={21} color="#38bdf8" />
                {room.name}
              </h2>
              <div style={{ fontSize: 13.5, color: '#94a3b8', marginTop: 4 }}>
                {room.mode === 'defusal' ? 'Bomb Defusal' : 'Team Deathmatch'} • {room.players.length}/{room.maxPlayers} players
              </div>
            </div>
            <button className="btn-ghost" onClick={onLeaveRoom}>
              <LogOut size={16} /> Leave Room
            </button>
          </div>

          {/* Passcode + Hotspot QR Share */}
          <div className={lanInfo?.qrDataUrl ? 'lobby-share-grid' : ''}>
            <div className="passcode-hero">
              <span style={{ fontSize: 13, color: '#fde68a', fontWeight: 600 }}>
                Code
              </span>
              <span className="digits">{room.code}</span>
              <button className="btn-ghost" style={{ padding: '6px 12px', fontSize: 13 }} onClick={copyCode}>
                {copiedCode ? <Check size={14} color="#22c55e" /> : <Copy size={14} />}
                {copiedCode ? 'Copied' : 'Copy'}
              </button>
            </div>

            {lanInfo?.qrDataUrl && (
              <div className="hotspot-box">
                <img src={lanInfo.qrDataUrl} alt="Join QR" className="hotspot-qr" />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, minWidth: 0 }}>
                  <strong style={{ color: '#fff' }}>Scan to join</strong>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <code style={{ padding: '5px 9px', borderRadius: 7, background: 'rgba(0,0,0,0.45)', color: '#38bdf8', fontSize: 13, overflowWrap: 'anywhere' }}>
                      {lanInfo.primaryUrl}
                    </code>
                    <button className="btn-ghost" style={{ padding: '5px 10px', fontSize: 12.5 }} onClick={copyUrl}>
                      {copiedUrl ? <Check size={13} color="#22c55e" /> : <Copy size={13} />} Copy
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Host Room Settings */}
          {isHost && (
            <div className="lobby-settings-grid">
              <div>
                <span className="field-label">Mode</span>
                <div className="seg-group">
                  <button className={`seg-btn ${room.mode === 'defusal' ? 'active' : ''}`} onClick={() => onUpdateSettings({ mode: 'defusal' })}>Defusal</button>
                  <button className={`seg-btn ${room.mode === 'tdm' ? 'active' : ''}`} onClick={() => onUpdateSettings({ mode: 'tdm' })}>Deathmatch</button>
                </div>
              </div>
              <div>
                <span className="field-label">Add Bots</span>
                <div className="seg-group">
                  <button className={`seg-btn ${room.botFill ? 'active' : ''}`} onClick={() => onUpdateSettings({ botFill: true })}>On</button>
                  <button className={`seg-btn ${!room.botFill ? 'active' : ''}`} onClick={() => onUpdateSettings({ botFill: false })}>Off</button>
                </div>
              </div>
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
                      className={`seg-btn ${(room.difficulty === d.id || (room.difficulty === 'normal' && d.id === 'medium') || (room.difficulty === 'hard' && d.id === 'expert')) ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ difficulty: d.id })}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="field-label">Team Size</span>
                <div className="seg-group seg-4">
                  {[2, 3, 4, 5].map((n) => (
                    <button key={n} className={`seg-btn ${room.teamSize === n ? 'active' : ''}`} onClick={() => onUpdateSettings({ teamSize: n })}>
                      {n}v{n}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Teams */}
          <div className="team-columns">
            <div className="team-col ct">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#38bdf8', fontWeight: 700 }}>
                  <Shield size={16} /> COUNTER-TERRORISTS ({ctPlayers.length})
                </span>
                <button className="btn-ghost" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => onSwitchTeam('ct')}>
                  Join CT
                </button>
              </div>
              {ctPlayers.map((p) => (
                <div key={p.id} className="player-slot">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {p.isHost && <Crown size={14} color="#f59e0b" />}
                    {p.name}
                    {p.id === myId && <span style={{ fontSize: 10, color: '#38bdf8' }}>(YOU)</span>}
                  </span>
                  <span style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'var(--font-mono)' }}>{p.ping}ms</span>
                </div>
              ))}
              {ctPlayers.length === 0 && <div style={{ fontSize: 12, color: '#64748b' }}>Empty — bots can fill</div>}
            </div>

            <div className="team-col t">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#f59e0b', fontWeight: 700 }}>
                  <Flame size={16} /> TERRORISTS ({tPlayers.length})
                </span>
                <button className="btn-ghost" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => onSwitchTeam('t')}>
                  Join T
                </button>
              </div>
              {tPlayers.map((p) => (
                <div key={p.id} className="player-slot">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {p.isHost && <Crown size={14} color="#f59e0b" />}
                    {p.name}
                    {p.id === myId && <span style={{ fontSize: 10, color: '#f59e0b' }}>(YOU)</span>}
                  </span>
                  <span style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'var(--font-mono)' }}>{p.ping}ms</span>
                </div>
              ))}
              {tPlayers.length === 0 && <div style={{ fontSize: 12, color: '#64748b' }}>Empty — bots can fill</div>}
            </div>
          </div>

          {isHost ? (
            <button className="btn-primary" onClick={onStartGame}>
              <Play size={18} fill="currentColor" />
              Start Battle
            </button>
          ) : (
            <div style={{ textAlign: 'center', padding: 12, fontSize: 14, color: '#94a3b8' }}>
              Waiting for host to start the match...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
