// Merkado stall buying, Home storage chest, wardrobe and table customize panels.
import { useState } from 'react';
import { APRON_COLORS, FURNITURE, FURNITURE_BY_ID, HATS } from '../data/furniture';
import { DISHES } from '../data/dishes';
import { INGREDIENT_BY_ID, StallCategory, ingredientsForStall } from '../data/ingredients';
import { formatCash } from '../sim/economy';
import { dispatch, useStore } from '../state/store';
import { Modal } from './Modal';

export function StallPanel(props: { onClose: () => void; category: string }) {
  const snap = useStore((s) => s.snap);
  const [msg, setMsg] = useState('');
  if (!snap) return null;
  const items = ingredientsForStall(props.category as StallCategory);
  const needed = new Set(DISHES.filter((d) => snap.menu.includes(d.id)).flatMap((d) => d.ingredients));
  const basketN = Object.values(snap.basket).reduce((a, b) => a + b, 0);
  return (
    <Modal title={`${props.category} stall`} onClose={props.onClose} accent="#F2B134">
      <div className="shop-top">
        <span>
          Cash <b>{formatCash(snap.cash)}</b>
        </span>
        <span>
          Basket {basketN} · Cooler {snap.coolerUsed}/{snap.coolerCap}
        </span>
      </div>
      <ul className="stall-list">
        {items.map((i) => (
          <li key={i.id} className={needed.has(i.id) ? 'needed' : ''}>
            <span className="menu-emoji">{i.emoji}</span>
            <span className="menu-info">
              <b>{i.name}</b>
              <small>
                {formatCash(i.price)} each · basket {snap.basket[i.id] ?? 0} · cooler {snap.cooler[i.id] ?? 0}
                {needed.has(i.id) ? ' · on your menu' : ''}
              </small>
            </span>
            {[1, 5, 10].map((q) => (
              <button
                key={q}
                className="btn btn-small"
                disabled={snap.cash < i.price * q}
                onClick={() => {
                  const r = dispatch({ t: 'buyIngredient', id: i.id, qty: q });
                  setMsg(r.msg ?? '');
                }}
              >
                +{q}
              </button>
            ))}
          </li>
        ))}
      </ul>
      <p className="muted">Bring your basket back to the Puwesto and press [E] Stock Cooler.</p>
      <p className="msg" role="status">
        {msg}
      </p>
    </Modal>
  );
}

export function StoragePanel(props: { onClose: () => void }) {
  const snap = useStore((s) => s.snap);
  if (!snap) return null;
  const inv = Object.entries(snap.inventory).filter(([, n]) => n > 0);
  const basket = Object.entries(snap.basket).filter(([, n]) => n > 0);
  return (
    <Modal title="Storage chest" onClose={props.onClose}>
      <h3>Items and materials</h3>
      <div className="idx-grid">
        {inv.length === 0 && <p className="muted">Empty</p>}
        {inv.map(([id, n]) => (
          <div key={id} className="idx-card">
            <span className="idx-emoji">{FURNITURE_BY_ID[id]?.icon ?? '📦'}</span>
            <span>{FURNITURE_BY_ID[id]?.name ?? id}</span>
            <small>x{n}</small>
          </div>
        ))}
      </div>
      <h3>Market basket</h3>
      <div className="idx-grid">
        {basket.length === 0 && <p className="muted">Empty</p>}
        {basket.map(([id, n]) => (
          <div key={id} className="idx-card">
            <span className="idx-emoji">{INGREDIENT_BY_ID[id]?.emoji ?? '🧺'}</span>
            <span>{INGREDIENT_BY_ID[id]?.name ?? id}</span>
            <small>x{n}</small>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function WardrobePanel(props: { onClose: () => void }) {
  const snap = useStore((s) => s.snap);
  if (!snap) return null;
  return (
    <Modal title="Wardrobe" onClose={props.onClose}>
      <h3>Apron</h3>
      <div className="row">
        {Object.entries(APRON_COLORS).map(([n, hex]) => (
          <button key={n} className={`swatch ${snap.apron === n ? 'on' : ''}`} style={{ background: hex }} aria-label={`Apron ${n}`} onClick={() => dispatch({ t: 'setApron', color: n })} />
        ))}
      </div>
      <h3>Hat</h3>
      <div className="row">
        {HATS.map((h) => (
          <button key={h} className={`btn ${snap.hat === h ? 'btn-green' : ''}`} onClick={() => dispatch({ t: 'setHat', hat: h })}>
            {h}
          </button>
        ))}
      </div>
    </Modal>
  );
}

export function TableCustomizePanel(props: { onClose: () => void; tableId: number }) {
  const snap = useStore((s) => s.snap);
  if (!snap) return null;
  const table = snap.tables.find((t) => t.id === props.tableId);
  const tops = FURNITURE.filter((f) => f.kind === 'tabletop');
  return (
    <Modal title="Table Customize" onClose={props.onClose}>
      <p>Current top: {table?.skin ? FURNITURE_BY_ID[table.skin]?.name : 'Plain'}</p>
      <div className="cz-grid">
        <button className="cz-item" onClick={() => dispatch({ t: 'applyTableTop', tableId: props.tableId, topId: null })}>
          <span className="cz-icon">⬜</span>
          <span className="cz-name">Plain</span>
        </button>
        {tops.map((t) => (
          <button key={t.id} className={`cz-item ${table?.skin === t.id ? 'on' : ''}`} disabled={(snap.inventory[t.id] ?? 0) <= 0} onClick={() => dispatch({ t: 'applyTableTop', tableId: props.tableId, topId: t.id })}>
            <span className="cz-icon">{t.icon}</span>
            <span className="cz-name">{t.name}</span>
            <span className="cz-count">x{snap.inventory[t.id] ?? 0}</span>
          </button>
        ))}
      </div>
      <p className="muted">Buy table tops in the Shop (Counters and Table Tops), or redeem code COLON.</p>
    </Modal>
  );
}
