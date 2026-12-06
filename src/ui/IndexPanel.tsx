import { CUSTOMER_TYPES, RARITY } from '../data/customers';
import { DISHES } from '../data/dishes';
import { useStore } from '../state/store';
import { Modal } from './Modal';

export function IndexPanel(props: { onClose: () => void }) {
  const snap = useStore((s) => s.snap);
  if (!snap) return null;
  return (
    <Modal title="Index · Listahan" onClose={props.onClose} wide accent="#3DB5FF">
      <h3>
        Dishes {snap.index.dishes.length}/{DISHES.length}
      </h3>
      <div className="idx-grid">
        {DISHES.map((d) => {
          const k = snap.index.dishes.includes(d.id);
          return (
            <div key={d.id} className={`idx-card ${k ? '' : 'unknown'}`}>
              <span className="idx-emoji">{d.emoji}</span>
              <span>{k ? d.name : '???'}</span>
            </div>
          );
        })}
      </div>
      <h3>
        Customers {snap.index.customers.length}/{CUSTOMER_TYPES.length}
      </h3>
      <div className="idx-grid">
        {CUSTOMER_TYPES.map((c) => {
          const k = snap.index.customers.includes(c.id);
          return (
            <div key={c.id} className={`idx-card ${k ? '' : 'unknown'}`} title={k ? c.blurb : 'Not met yet'}>
              <span className="idx-emoji">🧑</span>
              <span>{k ? c.name : '???'}</span>
              <small style={{ color: RARITY[c.rarity].color }}>{RARITY[c.rarity].label}</small>
            </div>
          );
        })}
      </div>
      <p className="muted">
        Today: passed by {snap.dayStats.passedBy} · no seat {snap.dayStats.noSeat}
      </p>
    </Modal>
  );
}
