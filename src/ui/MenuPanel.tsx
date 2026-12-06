import { DISHES, FAMILY_NAMES } from '../data/dishes';
import { INGREDIENT_BY_ID } from '../data/ingredients';
import { formatCash, priceDrainMult } from '../sim/economy';
import { dispatch, useStore } from '../state/store';
import { Modal } from './Modal';

export function MenuPanel(props: { onClose: () => void }) {
  const snap = useStore((s) => s.snap);
  if (!snap) return null;
  const fams = new Set(snap.ownedFamilies);
  return (
    <Modal title={`Menu (${snap.menu.length}/${snap.menuSlots})`} onClose={props.onClose} wide accent="#F2B134">
      <div className="price-row">
        <label htmlFor="price">
          Price <b>{snap.priceMult.toFixed(2)}x</b> · patience drains {Math.round((priceDrainMult(snap.priceMult) - 1) * 100)}%{' '}
          {snap.priceMult >= 1 ? 'faster' : 'slower'}
        </label>
        <input
          id="price"
          type="range"
          min={0.8}
          max={1.5}
          step={0.05}
          value={snap.priceMult}
          onChange={(e) => dispatch({ t: 'setPriceMult', value: Number(e.target.value) })}
        />
      </div>
      <ul className="menu-list">
        {DISHES.map((d) => {
          const on = snap.menu.includes(d.id);
          const locked = d.level > snap.level;
          const famOk = fams.has(d.family);
          return (
            <li key={d.id} className={`menu-item ${on ? 'on' : ''} ${locked ? 'locked' : ''}`}>
              <span className="menu-emoji">{locked ? '🔒' : d.emoji}</span>
              <span className="menu-info">
                <b>{d.name}</b>
                <small>
                  {FAMILY_NAMES[d.family]} · {d.cookTime}s · {formatCash(Math.round(d.basePrice * snap.priceMult))} · Lv {d.level}
                </small>
                <small className="ings">{d.ingredients.map((i) => `${INGREDIENT_BY_ID[i]?.emoji ?? ''}${(snap.cooler[i] ?? 0)}`).join(' ')}</small>
                {!famOk && !locked && <small className="warn">Needs a {FAMILY_NAMES[d.family]} placed in your stall</small>}
              </span>
              <button className={`btn ${on ? 'btn-green' : ''}`} disabled={locked} aria-pressed={on} onClick={() => dispatch({ t: 'toggleMenuDish', dishId: d.id })}>
                {on ? 'On menu' : 'Add'}
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
