import { useRef, useState } from 'react';
import {
  Wifi,
  Users,
  Bot,
  Play,
  PlusCircle,
  LogIn,
  RefreshCw,
  Copy,
  Check,
  Shield,
  Flame,
  ArrowLeft,
  ChevronRight,
} from 'lucide-react';

export function MainMenu({
  playerName,
  onChangeName,
  serverOnline,
  lanInfo,
  rooms,
  error,
  onStartSolo,
  onCreateRoom,
  onJoinRoom,
  onRefreshRooms,
}) {
  const [step, setStep] = useState('home'); // 'home' | 'solo' | 'multiplayer'
  const [mpTab, setMpTab] = useState('create'); // 'create' | 'join'
  const [soloTeam, setSoloTeam] = useState('ct');
  const [soloMode, setSoloMode] = useState('defusal');
  const [soloDiff, setSoloDiff] = useState('medium');
  const [soloSize, setSoloSize] = useState(4);

  const [mpMode, setMpMode] = useState('defusal');
  const [mpDiff, setMpDiff] = useState('medium');
  const [mpTeam, setMpTeam] = useState('ct');
  const [mpBotFill, setMpBotFill] = useState(true);
  const [mpCustomCode, setMpCustomCode] = useState('');
  const [joinDigits, setJoinDigits] = useState(['', '', '', '']);
  const [copied, setCopied] = useState(false);

  const digitRefs = [useRef(null), useRef(null), useRef(null), useRef(null)];

  const handleDigitChange = (idx, value) => {
    const d = value.replace(/\D/g, '').slice(-1);
    const next = [...joinDigits];
    next[idx] = d;
    setJoinDigits(next);
    if (d && idx < 3) digitRefs[idx + 1].current?.focus();
  };

  const handleDigitKey = (idx, e) => {
    if (e.key === 'Backspace' && !joinDigits[idx] && idx > 0) {
      digitRefs[idx - 1].current?.focus();
    } else if (e.key === 'Enter' && joinDigits.join('').length === 4) {
      onJoinRoom({ code: joinDigits.join(''), team: mpTeam });
    }
  };

  const copyUrl = () => {
    if (!lanInfo?.primaryUrl) return;
    navigator.clipboard?.writeText(lanInfo.primaryUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const joinCode = joinDigits.join('');

  return (
    <div className="menu-backdrop">
      <div className="menu-shell menu-shell-single">
        {/* Header */}
        <div className="brand-bar">
          <div className="brand-title">
            <div className="brand-badge">D2</div>
            <h1>Dustline</h1>
          </div>

          <div className="status-pill">
            <span className={`status-dot ${serverOnline ? 'online' : 'offline'}`} />
            <span>{serverOnline ? 'Online' : 'Offline'}</span>
          </div>
        </div>

        {/* STEP 1: Choose Name & Mode */}
        {step === 'home' && (
          <div className="glass menu-card">
            <div>
              <label className="field-label">Your Name</label>
              <input
                className="text-input"
                maxLength={16}
                placeholder="Enter your name"
                value={playerName}
                onChange={(e) => onChangeName(e.target.value)}
              />
            </div>

            <div className="mode-choice-list">
              <button className="mode-choice-btn primary" onClick={() => setStep('solo')}>
                <span className="mode-choice-left">
                  <Bot size={22} />
                  <span>Play Solo</span>
                </span>
                <ChevronRight size={20} />
              </button>

              <button
                className="mode-choice-btn secondary"
                onClick={() => {
                  setStep('multiplayer');
                  onRefreshRooms();
                }}
              >
                <span className="mode-choice-left">
                  <Wifi size={22} />
                  <span>Multiplayer</span>
                </span>
                <ChevronRight size={20} />
              </button>
            </div>

            {lanInfo?.primaryUrl && (
              <div className="lan-mini-row">
                <span style={{ overflowWrap: 'anywhere' }}>{lanInfo.primaryUrl}</span>
                <button className="btn-ghost" style={{ padding: '6px 10px' }} onClick={copyUrl} aria-label="Copy link">
                  {copied ? <Check size={14} color="#22c55e" /> : <Copy size={14} />}
                </button>
              </div>
            )}
          </div>
        )}

        {/* STEP 2A: Solo Setup */}
        {step === 'solo' && (
          <div className="glass menu-card">
            <div className="card-header">
              <button className="btn-ghost" style={{ padding: '7px 12px' }} onClick={() => setStep('home')}>
                <ArrowLeft size={16} /> Back
              </button>
              <h2 className="card-title">
                <Bot size={20} color="#f59e0b" />
                Solo
              </h2>
            </div>

            <div>
              <span className="field-label">Mode</span>
              <div className="seg-group">
                <button className={`seg-btn ${soloMode === 'defusal' ? 'active' : ''}`} onClick={() => setSoloMode('defusal')}>
                  Bomb Defusal
                </button>
                <button className={`seg-btn ${soloMode === 'tdm' ? 'active' : ''}`} onClick={() => setSoloMode('tdm')}>
                  Deathmatch
                </button>
              </div>
            </div>

            <div>
              <span className="field-label">Team</span>
              <div className="seg-group">
                <button className={`seg-btn ct ${soloTeam === 'ct' ? 'active' : ''}`} onClick={() => setSoloTeam('ct')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Shield size={15} /> CT
                  </span>
                </button>
                <button className={`seg-btn t ${soloTeam === 't' ? 'active' : ''}`} onClick={() => setSoloTeam('t')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Flame size={15} /> T
                  </span>
                </button>
              </div>
            </div>

            <div>
              <span className="field-label">Bots</span>
              <div className="seg-group seg-3">
                {[
                  { id: 'easy', label: 'Easy' },
                  { id: 'medium', label: 'Medium' },
                  { id: 'expert', label: 'Expert' },
                ].map((d) => (
                  <button key={d.id} className={`seg-btn ${soloDiff === d.id ? 'active' : ''}`} onClick={() => setSoloDiff(d.id)}>
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="field-label">Players</span>
              <div className="seg-group seg-3">
                {[3, 4, 5].map((n) => (
                  <button key={n} className={`seg-btn ${soloSize === n ? 'active' : ''}`} onClick={() => setSoloSize(n)}>
                    {n} vs {n}
                  </button>
                ))}
              </div>
            </div>

            <button
              className="btn-primary"
              onClick={() =>
                onStartSolo({
                  playerName: playerName.trim() || 'Player',
                  team: soloTeam,
                  mode: soloMode,
                  difficulty: soloDiff,
                  teamSize: soloSize,
                })
              }
            >
              <Play size={18} fill="currentColor" />
              Play
            </button>
          </div>
        )}

        {/* STEP 2B: Multiplayer Setup */}
        {step === 'multiplayer' && (
          <div className="glass menu-card">
            <div className="card-header">
              <button className="btn-ghost" style={{ padding: '7px 12px' }} onClick={() => setStep('home')}>
                <ArrowLeft size={16} /> Back
              </button>
              <h2 className="card-title">
                <Wifi size={20} color="#38bdf8" />
                Multiplayer
              </h2>
            </div>

            <div className="tab-row">
              <button className={`tab-btn ${mpTab === 'create' ? 'active' : ''}`} onClick={() => setMpTab('create')}>
                <PlusCircle size={16} /> Create
              </button>
              <button className={`tab-btn ${mpTab === 'join' ? 'active' : ''}`} onClick={() => { setMpTab('join'); onRefreshRooms(); }}>
                <LogIn size={16} /> Join
              </button>
            </div>

            {error && <div className="error-box">{error}</div>}

            {!serverOnline && (
              <div className="error-box" style={{ borderColor: 'rgba(245,158,11,0.5)', background: 'rgba(245,158,11,0.14)', color: '#fde68a' }}>
                Server offline. Run <strong>npm run host</strong> first.
              </div>
            )}

            {mpTab === 'create' ? (
              <>
                <div>
                  <span className="field-label">Mode</span>
                  <div className="seg-group">
                    <button className={`seg-btn ${mpMode === 'defusal' ? 'active' : ''}`} onClick={() => setMpMode('defusal')}>Bomb Defusal</button>
                    <button className={`seg-btn ${mpMode === 'tdm' ? 'active' : ''}`} onClick={() => setMpMode('tdm')}>Deathmatch</button>
                  </div>
                </div>

                <div>
                  <span className="field-label">Bots</span>
                  <div className="seg-group seg-4">
                    <button className={`seg-btn ${!mpBotFill ? 'active' : ''}`} onClick={() => setMpBotFill(false)}>Off</button>
                    {[
                      { id: 'easy', label: 'Easy' },
                      { id: 'medium', label: 'Medium' },
                      { id: 'expert', label: 'Expert' },
                    ].map((d) => (
                      <button
                        key={d.id}
                        className={`seg-btn ${mpBotFill && mpDiff === d.id ? 'active' : ''}`}
                        onClick={() => { setMpBotFill(true); setMpDiff(d.id); }}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="field-label">Room Code (optional)</span>
                  <input
                    className="text-input"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="Auto"
                    value={mpCustomCode}
                    onChange={(e) => setMpCustomCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    style={{ letterSpacing: '0.14em' }}
                  />
                </div>

                {lanInfo?.qrDataUrl && (
                  <div className="hotspot-box">
                    <img src={lanInfo.qrDataUrl} alt="Join QR" className="hotspot-qr" />
                    <div style={{ fontSize: 14, lineHeight: 1.5, color: '#cbd5e1', minWidth: 0 }}>
                      <strong style={{ color: '#fff' }}>Scan to join</strong>
                      <br />
                      <span style={{ color: '#38bdf8', fontWeight: 500, overflowWrap: 'anywhere' }}>{lanInfo.primaryUrl}</span>
                    </div>
                  </div>
                )}

                <button
                  className="btn-secondary"
                  disabled={!serverOnline}
                  onClick={() =>
                    onCreateRoom({
                      code: mpCustomCode.length === 4 ? mpCustomCode : undefined,
                      mode: mpMode,
                      difficulty: mpDiff,
                      botFill: mpBotFill,
                      team: mpTeam,
                    })
                  }
                >
                  <PlusCircle size={18} />
                  Create Room
                </button>
              </>
            ) : (
              <>
                <div>
                  <span className="field-label" style={{ textAlign: 'center' }}>Room Code</span>
                  <div className="code-row">
                    {joinDigits.map((d, i) => (
                      <input
                        key={i}
                        ref={digitRefs[i]}
                        className="code-digit"
                        inputMode="numeric"
                        maxLength={1}
                        value={d}
                        onChange={(e) => handleDigitChange(i, e.target.value)}
                        onKeyDown={(e) => handleDigitKey(i, e)}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <span className="field-label">Team</span>
                  <div className="seg-group">
                    <button className={`seg-btn ct ${mpTeam === 'ct' ? 'active' : ''}`} onClick={() => setMpTeam('ct')}>CT</button>
                    <button className={`seg-btn t ${mpTeam === 't' ? 'active' : ''}`} onClick={() => setMpTeam('t')}>T</button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="field-label" style={{ margin: 0 }}>Rooms</span>
                    <button className="btn-ghost" style={{ padding: '4px 9px', fontSize: 12.5 }} onClick={onRefreshRooms}>
                      <RefreshCw size={12} /> Refresh
                    </button>
                  </div>
                  <div className="room-list">
                    {rooms.length === 0 ? (
                      <div style={{ fontSize: 13.5, color: '#94a3b8', textAlign: 'center', padding: 12 }}>
                        No rooms open
                      </div>
                    ) : (
                      rooms.map((r) => (
                        <div key={r.code} className="room-item">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 14.5 }}>{r.name}</div>
                            <div style={{ fontSize: 12.5, color: '#94a3b8' }}>
                              {r.code} • {r.mode === 'tdm' ? 'Deathmatch' : 'Defusal'} • {r.playerCount}/{r.maxPlayers}
                            </div>
                          </div>
                          <button
                            className="btn-ghost"
                            onClick={() => onJoinRoom({ code: r.code, team: mpTeam })}
                          >
                            <Users size={14} /> Join
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <button
                  className="btn-primary"
                  disabled={!serverOnline || joinCode.length !== 4}
                  onClick={() => onJoinRoom({ code: joinCode, team: mpTeam })}
                >
                  <LogIn size={18} />
                  Join
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
