import { X, ShoppingCart } from 'lucide-react';
import { BUY_LIST, WEAPONS } from '../../shared/weapons.js';

export function BuyMenu({ hud, onBuy, onClose }) {
  if (!hud) return null;
  const isFree = hud.mode === 'tdm';

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="glass modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h2 className="card-title">
            <ShoppingCart size={21} color="#f59e0b" />
            Weapons & Gear
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="money-val">{isFree ? 'Free (Deathmatch)' : `$${hud.money}`}</span>
            <button className="btn-ghost" style={{ padding: 7 }} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="buy-grid">
          {BUY_LIST.map((entry) => {
            const w = entry.isGear ? null : WEAPONS[entry.id];
            const name = entry.isGear ? entry.name : w.name;
            const price = entry.isGear ? entry.price : w.price;
            const canAfford = isFree || hud.money >= price;
            const owned =
              !entry.isGear &&
              (hud.loadout?.primary === entry.id || hud.loadout?.secondary === entry.id);

            return (
              <button
                key={entry.id}
                className="buy-item"
                disabled={!canAfford}
                onClick={() => onBuy(entry.id)}
              >
                <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 500 }}>
                  {entry.group}
                </span>
                <span style={{ fontSize: 16.5, fontWeight: 700 }}>{name}</span>
                {w && (
                  <span style={{ fontSize: 12.5, color: '#cbd5e1' }}>
                    Damage {w.damage} • Mag {w.magSize}
                  </span>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  <span className="buy-price">{isFree ? 'Free' : `$${price}`}</span>
                  {owned && <span style={{ fontSize: 12, color: '#38bdf8', fontWeight: 600 }}>Equipped</span>}
                </div>
              </button>
            );
          })}
        </div>

        <button className="btn-ghost" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
