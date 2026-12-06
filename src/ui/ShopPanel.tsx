import { useState } from 'react';
import { FURNITURE, SHOP_SECTIONS, ShopSection } from '../data/furniture';
import { RARITY } from '../data/customers';
import { formatCash } from '../sim/economy';
import { dispatch, useStore } from '../state/store';
import { Modal } from './Modal';

export function ShopPanel(props: { onClose: () => void; section?: string }) {
  const snap = useStore((s) => s.snap);
  const [section, setSection] = useState<ShopSection>((SHOP_SECTIONS as string[]).includes(props.section ?? '') ? (props.section as ShopSection) : 'Stoves');
  const [msg, setMsg] = useState('');
  if (!snap) return null;
  const items = FURNITURE.filter((f) => f.section === section);
  const restock = `${Math.floor(snap.restockIn / 60)}:${String(Math.floor(snap.restockIn % 60)).padStart(2, '0')}`;
  return (
    <Modal title="Tindahan · Shop" onClose={props.onClose} wide accent="#FF3D9A">
      <div className="shop-top">
        <span>
          Cash <b>{formatCash(snap.cash)}</b>
        </span>
        <span>Restock in {restock}</span>
      </div>
      <div className="cz-tabs" role="tablist">
        {SHOP_SECTIONS.map((s) => (
          <button key={s} role="tab" aria-selected={section === s} className={`cz-tab ${section === s ? 'on' : ''}`} onClick={() => setSection(s)}>
            {s}
          </button>
        ))}
      </div>
      <div className="shop-grid">
        {items.map((f) => {
          const stock = snap.shopStock[f.id] ?? 0;
          const owned = f.kind === 'tent' ? snap.unlocked.includes(f.id) : false;
          return (
            <div key={f.id} className="shop-item" style={{ borderColor: RARITY[f.rarity].color }}>
              <div className="shop-icon">{f.icon}</div>
              <div className="shop-name">{f.name}</div>
              <div className="shop-rar" style={{ color: RARITY[f.rarity].color }}>
                {RARITY[f.rarity].label}
              </div>
              <div className="shop-meta">
                {formatCash(f.price)} · stock {stock} · own {snap.inventory[f.id] ?? (owned ? 1 : 0)}
              </div>
              <button
                className="btn btn-green"
                disabled={stock <= 0 || snap.cash < f.price || owned}
                onClick={() => {
                  const r = dispatch({ t: 'buyShopItem', id: f.id, qty: 1 });
                  setMsg(r.msg ?? '');
                }}
              >
                {owned ? 'Owned' : stock <= 0 ? 'Sold out' : 'Buy'}
              </button>
            </div>
          );
        })}
      </div>
      <p className="msg" role="status">
        {msg}
      </p>
    </Modal>
  );
}
