import { FURNITURE_BY_ID, TENT_COLORS } from '../data/furniture';
import { UPGRADES, upgradeValue } from '../data/upgrades';
import { formatCash } from '../sim/economy';
import { dispatch, useStore } from '../state/store';
import { Modal } from './Modal';

export function PuwestoPanel(props: { onClose: () => void }) {
  const snap = useStore((s) => s.snap);
  if (!snap) return null;
  const stars = '★★★★★'.slice(0, Math.floor(snap.stars)) + (snap.stars % 1 ? '½' : '') + '☆☆☆☆☆'.slice(0, 5 - Math.ceil(snap.stars));
  return (
    <Modal title="Puwesto" onClose={props.onClose} wide accent="#C8553D">
      <div className="stats">
        <div>
          <span className="stars" aria-label={`${snap.stars} stars`}>
            {stars}
          </span>
        </div>
        <div>
          Level <b>{snap.level}</b>
          <div className="xpbar">
            <span style={{ width: `${Math.round((snap.xp / snap.xpNext) * 100)}%` }} />
          </div>
          <small>
            {snap.xp}/{snap.xpNext} XP
          </small>
        </div>
        <div>
          Lifetime <b>{formatCash(snap.lifetimeEarnings)}</b>
        </div>
        <div>
          Seats <b>{snap.seats}</b> · Counter <b>{snap.counterSlots}</b> · Cooler{' '}
          <b>
            {snap.coolerUsed}/{snap.coolerCap}
          </b>
        </div>
      </div>
      <h3>Upgrades</h3>
      <ul className="upg-list">
        {UPGRADES.map((u) => {
          const lvl = snap.upgrades[u.id] ?? 0;
          const next = u.levels[lvl];
          const cur = upgradeValue(u.id, lvl);
          return (
            <li key={u.id} className="upg">
              <div>
                <b>{u.name}</b> <small>{u.desc}</small>
                <div className="muted">
                  {u.base ? `Now ${cur}` : lvl ? 'Owned' : 'Not owned'} {next ? `→ ${next.value}` : '(max)'}
                </div>
                {next && (
                  <div className="cost">
                    {formatCash(next.cash)}{' '}
                    {Object.entries(next.materials).map(([m, n]) => (
                      <span key={m} className={(snap.inventory[m] ?? 0) >= n ? '' : 'warn'}>
                        {FURNITURE_BY_ID[m]?.icon} {n} {FURNITURE_BY_ID[m]?.name} ({snap.inventory[m] ?? 0}){' '}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <button className="btn btn-green" disabled={!next} onClick={() => dispatch({ t: 'buyUpgrade', id: u.id })}>
                {next ? 'Upgrade' : 'Max'}
              </button>
            </li>
          );
        })}
      </ul>
      <h3>Tent colour</h3>
      <div className="row">
        {Object.entries(TENT_COLORS).map(([n, hex]) => (
          <button key={n} className={`swatch ${snap.tentColor === n ? 'on' : ''}`} style={{ background: hex }} aria-label={`Tent ${n}`} onClick={() => dispatch({ t: 'setTentColor', color: n })} />
        ))}
      </div>
    </Modal>
  );
}
