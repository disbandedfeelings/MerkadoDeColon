// CUSTOMIZE: category tabs, inventory grid with stock counts, red Remove button.
// Does not pause the game.
import { CUSTOMIZE_CATEGORIES, FURNITURE, TENT_COLORS } from '../data/furniture';
import { RARITY } from '../data/customers';
import { dispatch, useStore } from '../state/store';

export function CustomizePanel(props: { onClose: () => void }) {
  const snap = useStore((s) => s.snap);
  const cz = useStore((s) => s.customize);
  const set = useStore((s) => s.setCustomize);
  if (!snap) return null;
  const items = FURNITURE.filter((f) => f.category === cz.category);
  const owned = (id: string) => snap.inventory[id] ?? 0;
  return (
    <section className="customize" aria-label="Customize">
      <header className="cz-head">
        <h2>CUSTOMIZE</h2>
        <div className="cz-actions">
          <button className="btn" onClick={() => set({ rot: ((cz.rot + 1) % 4) as 0 | 1 | 2 | 3 })} aria-label="Rotate (R)">
            ⟳ Rotate <kbd>R</kbd>
          </button>
          <button className="btn" onClick={() => dispatch({ t: 'undo' })} aria-label="Undo (Ctrl+Z)">
            ↶ Undo
          </button>
          <button
            className={`btn btn-red ${cz.removeMode ? 'on' : ''}`}
            aria-pressed={cz.removeMode}
            onClick={() => set({ removeMode: !cz.removeMode, selected: null })}
          >
            🗑 Remove
          </button>
          <button className="btn-x" onClick={props.onClose} aria-label="Close customize (B)">
            ✕
          </button>
        </div>
      </header>
      <div className="cz-tabs" role="tablist">
        {CUSTOMIZE_CATEGORIES.map((c) => (
          <button key={c} role="tab" aria-selected={cz.category === c} className={`cz-tab ${cz.category === c ? 'on' : ''}`} onClick={() => set({ category: c, selected: null })}>
            {c}
          </button>
        ))}
      </div>
      <div className="cz-grid">
        {cz.category === 'Tent' &&
          Object.entries(TENT_COLORS).map(([name, hex]) => {
            const ok = name === 'blue' || name === 'red' || snap.unlocked.includes(`tent_${name}`);
            return (
              <button key={name} className={`cz-item ${snap.tentColor === name ? 'on' : ''}`} disabled={!ok} onClick={() => dispatch({ t: 'setTentColor', color: name })}>
                <span className="cz-swatch" style={{ background: hex }} />
                <span className="cz-name">{name}</span>
                <span className="cz-count">{ok ? (snap.tentColor === name ? 'in use' : 'owned') : 'Shop'}</span>
              </button>
            );
          })}
        {cz.category === 'Counters' && (
          <button className={`cz-item ${snap.counterSkin === 'counter_basic' ? 'on' : ''}`} onClick={() => dispatch({ t: 'applyCounterSkin', id: 'counter_basic' })}>
            <span className="cz-icon">🪵</span>
            <span className="cz-name">Basic Counter</span>
            <span className="cz-count">default</span>
          </button>
        )}
        {cz.category !== 'Tent' &&
          items.map((f) => {
            const n = owned(f.id);
            const placeable = f.kind !== 'counterskin' && f.kind !== 'tabletop';
            const on = cz.selected === f.id || (f.kind === 'counterskin' && snap.counterSkin === f.id);
            return (
              <button
                key={f.id}
                className={`cz-item ${on ? 'on' : ''}`}
                disabled={n <= 0}
                title={f.kind === 'tabletop' ? 'Apply at a table with [E] Table Customize' : f.name}
                onClick={() => {
                  if (f.kind === 'counterskin') dispatch({ t: 'applyCounterSkin', id: f.id });
                  else if (placeable) set({ selected: cz.selected === f.id ? null : f.id, removeMode: false });
                }}
                style={{ borderColor: RARITY[f.rarity].color }}
              >
                <span className="cz-icon">{f.icon}</span>
                <span className="cz-name">{f.name}</span>
                <span className="cz-count">x{n}</span>
              </button>
            );
          })}
      </div>
      <p className="cz-hint">
        {cz.removeMode
          ? 'Click a placed item to pick it back up.'
          : cz.selected
            ? 'Click to place. Green = valid, red = not. R rotates.'
            : 'Pick an item. Appliances go on the green cook-zone pads; tables and stools in the seating zone.'}
      </p>
    </section>
  );
}
