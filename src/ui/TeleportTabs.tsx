import type { DistrictId } from '../types';
import { t } from '../data/i18n';
import { useStore } from '../state/store';
import { Icon } from './Icons';

export function TeleportTabs(props: { onTeleport: (d: DistrictId) => void }) {
  const snap = useStore((s) => s.snap);
  if (!snap) return null;
  const lang = snap.settings.language;
  const done = snap.tutorialStep >= 6;
  const tabs: { id: DistrictId; label: string; cls: string; enabled: boolean }[] = [
    { id: 'grocery', label: t('grocery', lang), cls: 'tab-amber', enabled: done || snap.tutorialStep >= 3 },
    { id: 'home', label: t('home', lang), cls: 'tab-white', enabled: done },
    { id: 'shop', label: t('tindahan', lang), cls: 'tab-magenta', enabled: done },
  ];
  const away = snap.district !== 'eatery';
  const restock = `${Math.floor(snap.restockIn / 60)}:${String(Math.floor(snap.restockIn % 60)).padStart(2, '0')}`;
  return (
    <nav className="tabs" aria-label="Teleport">
      {away && (
        <button className="tab tab-terracotta" onClick={() => props.onTeleport('eatery')}>
          <span>
            <Icon name="back" size={18} strokeWidth={3} /> {t('back', lang)}
          </span>
        </button>
      )}
      {tabs.map((tb) =>
        tb.enabled || tb.id === 'grocery' ? (
          <button
            key={tb.id}
            className={`tab ${tb.cls} ${snap.district === tb.id ? 'active' : ''}`}
            disabled={!tb.enabled}
            aria-pressed={snap.district === tb.id}
            onClick={() => props.onTeleport(tb.id)}
            title={tb.enabled ? `Go to ${tb.label}` : 'Finish the tutorial first'}
          >
            {tb.label}
            {tb.id === 'shop' && <span className="tab-sub">⟳ {restock}</span>}
          </button>
        ) : null,
      )}
    </nav>
  );
}
