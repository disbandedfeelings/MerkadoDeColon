import { RARITY } from '../data/customers';
import { game, useStore } from '../state/store';
import { t } from '../data/i18n';

export function TicketRail() {
  const snap = useStore((s) => s.snap);
  const open = useStore((s) => s.railOpen);
  const toggle = useStore((s) => s.toggleRail);
  if (!snap) return null;
  const lang = snap.settings.language;
  return (
    <section className={`rail ${open ? '' : 'collapsed'}`} aria-label="Ticket rail">
      <button className="rail-toggle" onClick={toggle} aria-expanded={open} aria-label="Toggle ticket rail (Tab)">
        🎫 {t('tickets', lang)} ({snap.tickets.length}) {open ? '▸' : '◂'}
      </button>
      {open && (
        <ul className="rail-list">
          {snap.tickets.length === 0 && <li className="rail-empty">No orders yet</li>}
          {snap.tickets.map((tk) => (
            <li key={tk.id}>
              <button
                className={`ticket st-${tk.state}`}
                onClick={() => {
                  const sim = game.sim;
                  const c = sim?.customerById(tk.customerId);
                  if (c && game.panTo) game.panTo(c.pos.x, c.pos.y);
                }}
                aria-label={`Seat ${tk.seat} ${tk.name} ${tk.dish} ${tk.label}`}
              >
                <span className="t-emoji">{tk.emoji}</span>
                <span className="t-main">
                  <span className="t-top">
                    <b>#{tk.seat}</b> <span style={{ color: RARITY[tk.rarity].color }}>{tk.name}</span>
                  </span>
                  <span className="t-bar">
                    <span style={{ width: `${Math.round(tk.patience * 100)}%`, background: tk.patience > 0.5 ? '#34C759' : tk.patience > 0.25 ? '#FFCC00' : '#FF3B30' }} />
                  </span>
                  <span className="t-label">{tk.label}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
