// HUD composition: tabs, objective, code ticket, cash, clock, rail, toasts, panels.
import type { DistrictId } from '../types';
import type { Input } from '../engine/input';
import { formatCash } from '../sim/economy';
import { t } from '../data/i18n';
import { DISTRICT_NAMES } from '../world/tiles';
import { useStore } from '../state/store';
import { Icon } from './Icons';
import { TeleportTabs } from './TeleportTabs';
import { Sidebar } from './Sidebar';
import { Toasts } from './Toasts';
import { TicketRail } from './TicketRail';
import { Tutorial } from './Tutorial';
import { CustomizePanel } from './CustomizePanel';
import { ShopPanel } from './ShopPanel';
import { MenuPanel } from './MenuPanel';
import { IndexPanel } from './IndexPanel';
import { PuwestoPanel } from './PuwestoPanel';
import { SettingsPanel } from './SettingsPanel';
import { CodeModal } from './CodeModal';
import { DaySummary } from './DaySummary';
import { MobileControls } from './MobileControls';
import { StallPanel, StoragePanel, TableCustomizePanel, WardrobePanel } from './MiscPanels';

export function Hud(props: { onTeleport: (d: DistrictId) => void; input: Input; touch: boolean; onCloseCustomize: () => void; onAckDay: () => void }) {
  const snap = useStore((s) => s.snap);
  const panel = useStore((s) => s.panel);
  const panelData = useStore((s) => s.panelData);
  const close = useStore((s) => s.closePanel);
  const open = useStore((s) => s.openPanel);
  const cz = useStore((s) => s.customize.open);
  const fading = useStore((s) => s.fading);
  if (!snap) return <div className="loading">Lighting up the Merkado…</div>;
  const lang = snap.settings.language;
  const night = snap.hour >= 18;
  const done = snap.tutorialStep >= 6;
  return (
    <div className="hud">
      <div className={`fade ${fading ? 'on' : ''}`} />
      <header className="top">
        <TeleportTabs onTeleport={props.onTeleport} />
        <Tutorial />
      </header>
      {done && (
        <button className="code-btn" aria-label="Redeem code" onClick={() => open('code')}>
          <Icon name="ticket" size={24} />
        </button>
      )}
      <div className="district-label">
        <Icon name="pin" size={22} />
        <span className="dl-text">
          <span className="dl-kicker">Colon Street</span>
          <span className="dl-name">
            {DISTRICT_NAMES[snap.district]} · {t('day', lang)} {snap.day}
          </span>
        </span>
      </div>
      <Sidebar />
      <TicketRail />
      <Toasts />
      <div className="cash">
        <div className={`pct ${snap.pctChange !== null && snap.pctChange < 0 ? 'down' : ''}`}>
          {snap.pctChange === null ? `today +${formatCash(snap.todayGross)}` : `${snap.pctChange >= 0 ? '▲' : '▼'} ${Math.abs(snap.pctChange).toFixed(0)}% vs yesterday`}
        </div>
        <div className="cash-val" aria-label="Cash">
          <span className="coin">₱</span>
          {formatCash(snap.cash).replace('₱', '')}
        </div>
        <div className="lvl">
          {t('level', lang)} {snap.level} · {'★'.repeat(Math.floor(snap.stars))}
          {snap.stars % 1 ? '½' : ''}
          {snap.stars === 0 ? '☆' : ''}
        </div>
      </div>
      <div className={`clock ${night ? 'night' : ''}`} aria-label={`Time ${snap.clock}`}>
        <Icon className="clock-icon" size={24} name={snap.weather.rain > 0.02 ? (snap.weather.rain > 0.6 ? 'storm' : 'rain') : night ? 'moon' : 'sun'} />
        <span className="clock-time">{snap.clock}</span>
        {snap.weather.festival && (
          <span className="clock-pill sinulog" title="Sinulog night: fireworks and a parade">
            Sinulog
          </span>
        )}
        <span className={`clock-pill phase-${snap.phase.toLowerCase()}`}>{snap.phase === 'PREP' ? 'Prep' : snap.phase === 'SERVICE' ? 'Open' : 'Closing'}</span>
      </div>
      {snap.carrying.length > 0 && (
        <div className="hands">
          {snap.carrying.map((c, i) => (
            <span key={i}>
              {c.emoji} #{c.seat}
            </span>
          ))}
        </div>
      )}
      {props.touch && <MobileControls input={props.input} />}
      {cz && <CustomizePanel onClose={props.onCloseCustomize} />}
      {panel === 'shop' && <ShopPanel onClose={close} section={panelData} />}
      {panel === 'menu' && <MenuPanel onClose={close} />}
      {panel === 'index' && <IndexPanel onClose={close} />}
      {panel === 'puwesto' && <PuwestoPanel onClose={close} />}
      {panel === 'settings' && <SettingsPanel onClose={close} />}
      {panel === 'code' && <CodeModal onClose={close} />}
      {panel === 'stall' && <StallPanel onClose={close} category={panelData ?? 'Meat'} />}
      {panel === 'storage' && <StoragePanel onClose={close} />}
      {panel === 'wardrobe' && <WardrobePanel onClose={close} />}
      {panel === 'tablecustomize' && <TableCustomizePanel onClose={close} tableId={Number(panelData)} />}
      {panel === 'summary' && snap.summary && <DaySummary onClose={props.onAckDay} />}
    </div>
  );
}
