import { X, Trophy, Shield, Flame, RotateCcw } from 'lucide-react';

export function Scoreboard({ hud, onClose, isMatchEnd = false, onRematch, onLeave }) {
  if (!hud) return null;
  const ct = hud.players.filter((p) => p.team === 'ct').sort((a, b) => b.score - a.score || b.kills - a.kills);
  const t = hud.players.filter((p) => p.team === 't').sort((a, b) => b.score - a.score || b.kills - a.kills);

  const renderRows = (list) =>
    list.map((p) => (
      <tr key={p.id} style={{ opacity: p.alive ? 1 : 0.55, background: p.isLocal ? 'rgba(255,255,255,0.06)' : 'transparent' }}>
        <td style={{ fontFamily: 'var(--font-display)', fontWeight: p.isLocal ? 700 : 600 }}>
          {p.name} {p.isLocal ? '(YOU)' : ''}
        </td>
        <td>{p.kills}</td>
        <td>{p.deaths}</td>
        <td>{p.score}</td>
        <td>{p.isBot ? 'BOT' : `${p.ping}ms`}</td>
      </tr>
    ));

  return (
    <div className="modal-overlay" onClick={isMatchEnd ? undefined : onClose}>
      <div className="glass modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">
            <Trophy size={20} color="#f59e0b" />
            {isMatchEnd
              ? hud.matchResult?.winner === 'draw'
                ? 'Match Draw'
                : hud.matchResult?.winner === 'ct'
                  ? 'Counter-Terrorists Victory!'
                  : 'Terrorists Victory!'
              : 'Match Scoreboard'}
          </h2>
          {!isMatchEnd && (
            <button className="btn-ghost" style={{ padding: 7 }} onClick={onClose}>
              <X size={16} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', gap: 28, fontFamily: 'var(--font-mono)', fontSize: 28, fontWeight: 700 }}>
          <span style={{ color: '#38bdf8' }}>CT {hud.score.ct}</span>
          <span style={{ color: '#64748b' }}>:</span>
          <span style={{ color: '#f59e0b' }}>{hud.score.t} T</span>
        </div>

        <div className="sb-scroll">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#38bdf8', fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
            <Shield size={15} /> Defense (CT)
          </div>
          <table className="sb-table">
            <thead>
              <tr><th>Player</th><th>Kills</th><th>Deaths</th><th>Score</th><th>Ping</th></tr>
            </thead>
            <tbody>{renderRows(ct)}</tbody>
          </table>
        </div>

        <div className="sb-scroll">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#f59e0b', fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
            <Flame size={15} /> Attack (T)
          </div>
          <table className="sb-table">
            <thead>
              <tr><th>Player</th><th>Kills</th><th>Deaths</th><th>Score</th><th>Ping</th></tr>
            </thead>
            <tbody>{renderRows(t)}</tbody>
          </table>
        </div>

        {isMatchEnd ? (
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn-primary" onClick={onRematch}>
              <RotateCcw size={16} /> Play Again
            </button>
            <button className="btn-ghost" onClick={onLeave}>
              Exit to Menu
            </button>
          </div>
        ) : (
          <button className="btn-ghost" onClick={onClose}>Back to Battle</button>
        )}
      </div>
    </div>
  );
}
