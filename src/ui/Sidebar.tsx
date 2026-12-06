import type { PanelId } from '../sim/entities';
import { t } from '../data/i18n';
import { useStore } from '../state/store';
import { Icon, type IconName } from './Icons';

const BUTTONS: { id: PanelId; icon: IconName; key: string; label: string; minStep: number }[] = [
  { id: 'shop', icon: 'shop', key: '', label: 'shop', minStep: 6 },
  { id: 'menu', icon: 'menu', key: 'M', label: 'menu', minStep: 4 },
  { id: 'index', icon: 'book', key: '', label: 'index', minStep: 6 },
  { id: 'puwesto', icon: 'stall', key: '', label: 'puwesto', minStep: 6 },
  { id: 'settings', icon: 'gear', key: 'Esc', label: 'settings', minStep: 1 },
];

export function Sidebar() {
  const snap = useStore((s) => s.snap);
  const open = useStore((s) => s.openPanel);
  if (!snap) return null;
  const lang = snap.settings.language;
  return (
    <aside className="sidebar" aria-label="Main menu">
      {BUTTONS.map((b) => {
        const enabled = snap.tutorialStep >= b.minStep;
        const label = t(b.label, lang);
        return (
          <button
            key={b.id}
            className={`side-btn ${enabled ? '' : 'hidden-btn'}`}
            disabled={!enabled}
            aria-label={`${label}${b.key ? ` (${b.key})` : ''}`}
            onClick={() => open(b.id)}
          >
            <Icon name={b.icon} size={26} />
            <span className="tip">
              {label}
              {b.key && <kbd>{b.key}</kbd>}
            </span>
          </button>
        );
      })}
    </aside>
  );
}
