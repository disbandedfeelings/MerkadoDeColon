// Settings: a tabbed panel (Sound, Display, Camera, Controls, Save data).
// Layout follows the "Neon Sari-Sari" design made in Claude Design and Figma.
import { useRef, useState, type KeyboardEvent } from 'react';
import { GRAPHICS_PRESETS, type GraphicsPreset, type Settings } from '../types';
import { dispatch, game, useStore } from '../state/store';
import { Modal } from './Modal';
import { Icon, type IconName } from './Icons';
import { FieldRow, Keys, Segmented, SliderRow, SwitchRow } from './controls';

type Tab = 'sound' | 'display' | 'camera' | 'controls' | 'save';
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'sound', label: 'Sound', icon: 'sound' },
  { id: 'display', label: 'Display', icon: 'display' },
  { id: 'camera', label: 'Camera', icon: 'camera' },
  { id: 'controls', label: 'Controls', icon: 'controls' },
  { id: 'save', label: 'Save data', icon: 'save' },
];

const GRAPHICS_HINT: Record<GraphicsPreset, string> = {
  auto: 'Steps bloom, shadows and resolution down by itself if frames run slow.',
  low: 'No bloom or shadows, lower resolution. For older laptops and phones.',
  medium: 'Bloom on, soft shadows off. A good middle.',
  high: 'Everything on at full resolution.',
};

const CONTROLS: [string, string[] | string][] = [
  ['Walk', ['W', 'A', 'S', 'D']],
  ['Interact', ['E']],
  ['Look around', 'drag or Q / R'],
  ['Street / overhead camera', ['V']],
  ['Customize stall', ['B']],
  ['Photo mode', ['P']],
  ['Menu', ['M']],
  ['Ticket rail', ['Tab']],
  ['Zoom camera', 'mouse wheel'],
  ['Settings', ['Esc']],
];

export function SettingsPanel(props: { onClose: () => void }) {
  const snap = useStore((s) => s.snap);
  const [tab, setTab] = useState<Tab>('sound');
  const [io, setIo] = useState('');
  const [msg, setMsg] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  if (!snap) return null;
  const s = snap.settings;
  const set = (settings: Partial<Settings>) => dispatch({ t: 'setSettings', settings });
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = (i + d + TABS.length) % TABS.length;
    const t = TABS[next];
    if (!t) return;
    setTab(t.id);
    tabRefs.current[next]?.focus();
  };

  return (
    <Modal title="Settings" onClose={props.onClose} icon="gear" aside="Mga setting" className="settings">
      <div className="settings-body">
        <nav className="set-nav" role="tablist" aria-label="Settings sections" aria-orientation="vertical">
          {TABS.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              id={`set-tab-${t.id}`}
              role="tab"
              aria-selected={tab === t.id}
              aria-controls={`set-panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              className={`set-tab ${tab === t.id ? 'on' : ''}`}
              onClick={() => setTab(t.id)}
              onKeyDown={(e) => onTabKey(e, i)}
            >
              <Icon name={t.icon} />
              <span>{t.label}</span>
            </button>
          ))}
          <div className="set-tip">
            <b>Tip:</b> press <kbd className="keycap">Esc</kbd> any time to open this.
          </div>
        </nav>

        <section className="set-panel" role="tabpanel" id={`set-panel-${tab}`} aria-labelledby={`set-tab-${tab}`}>
          {tab === 'sound' && (
            <>
              <h3>Sound</h3>
              <SliderRow title="Master volume" hint="Everything you hear" value={s.master} min={0} max={1} step={0.05} format={pct} onChange={(v) => set({ master: v })} />
              <SliderRow title="Music" hint="The market radio" value={s.music} min={0} max={1} step={0.05} format={pct} onChange={(v) => set({ music: v })} />
              <SliderRow title="Effects" hint="Sizzles, coins, clicks" value={s.sfx} min={0} max={1} step={0.05} format={pct} onChange={(v) => set({ sfx: v })} />
              <SliderRow title="Street sounds" hint="Vendors, grills, jeepneys, rain" value={s.ambience} min={0} max={1} step={0.05} format={pct} onChange={(v) => set({ ambience: v })} />
              <FieldRow title="Language" hint="Menus and shouts">
                <Segmented
                  label="Language"
                  value={s.language}
                  options={[
                    { value: 'en', label: 'English' },
                    { value: 'ceb', label: '+ Cebuano flavour' },
                  ]}
                  onChange={(v) => set({ language: v })}
                />
              </FieldRow>
            </>
          )}

          {tab === 'display' && (
            <>
              <h3>Display</h3>
              <FieldRow title="Graphics quality" hint={GRAPHICS_HINT[s.graphics]} stacked>
                <Segmented<GraphicsPreset>
                  label="Graphics quality"
                  value={s.graphics}
                  disabled={!s.view3d}
                  options={GRAPHICS_PRESETS.map((g) => ({ value: g, label: g[0]?.toUpperCase() + g.slice(1) }))}
                  onChange={(v) => set({ graphics: v })}
                />
              </FieldRow>
              <SwitchRow title="Night lighting" hint="Glowing bulbs, bloom and shadows" checked={s.lighting} onChange={(v) => set({ lighting: v })} />
              <SwitchRow title="3D street view" hint="Off switches to the classic 2D map" checked={s.view3d} onChange={(v) => set({ view3d: v })} />
            </>
          )}

          {tab === 'camera' && (
            <>
              <h3>Camera</h3>
              {!s.view3d && <p className="set-note">These apply to the 3D street view, which is off. Turn it on under Display.</p>}
              <SliderRow title="Field of view" hint="Wider shows more street" value={s.fov} min={50} max={75} step={1} format={(v) => `${v}°`} disabled={!s.view3d} onChange={(v) => set({ fov: v })} />
              <SliderRow
                title="Look speed"
                hint="Drag and Q / R turning"
                value={s.lookSpeed}
                min={0.3}
                max={2.5}
                step={0.1}
                format={(v) => `${v.toFixed(1)}×`}
                disabled={!s.view3d}
                onChange={(v) => set({ lookSpeed: v })}
              />
              <SwitchRow title="Invert look up / down" hint="Drag up to look down" checked={s.invertY} disabled={!s.view3d} onChange={(v) => set({ invertY: v })} />
              <SwitchRow title="Head bob" hint="The camera bounces as you walk" checked={s.headBob} disabled={!s.view3d} onChange={(v) => set({ headBob: v })} />
            </>
          )}

          {tab === 'controls' && (
            <>
              <h3>Controls</h3>
              <ul className="key-grid">
                {CONTROLS.map(([label, keys]) => (
                  <li key={label} className="key-row">
                    <span>{label}</span>
                    {typeof keys === 'string' ? <span className="row-hint">{keys}</span> : <Keys keys={keys} />}
                  </li>
                ))}
              </ul>
            </>
          )}

          {tab === 'save' && (
            <>
              <h3>Save data</h3>
              <div className="card-row stacked">
                <label className="row-title" htmlFor="save-io">
                  Back up or move your stall
                </label>
                <textarea
                  id="save-io"
                  className="save-io"
                  value={io}
                  onChange={(e) => setIo(e.target.value)}
                  placeholder="Export puts your save here as text. Paste one in to import it."
                />
                <div className="row">
                  <button className="btn" onClick={() => setIo(game.exportSave?.() ?? '')}>
                    Export
                  </button>
                  <button
                    className="btn"
                    onClick={() => {
                      const err = game.importSave?.(io);
                      setMsg(err ?? 'Imported!');
                    }}
                  >
                    Import
                  </button>
                  <span className="msg" role="status">
                    {msg}
                  </span>
                </div>
              </div>
              <div className="danger-zone">
                <span className="row-text">
                  <span className="row-title">Start over</span>
                  <span className="row-hint">Deletes your stall, cash and progress. No undo.</span>
                </span>
                {!confirmReset ? (
                  <button className="btn btn-red" onClick={() => setConfirmReset(true)}>
                    Reset save
                  </button>
                ) : (
                  <span className="row">
                    <button className="btn btn-red" onClick={() => game.resetSave?.()}>
                      Yes, delete it
                    </button>
                    <button className="btn" onClick={() => setConfirmReset(false)}>
                      Keep it
                    </button>
                  </span>
                )}
              </div>
            </>
          )}

          <footer className="set-foot">
            <span className="row-hint">Changes save as you go.</span>
            <button className="btn btn-primary" onClick={props.onClose}>
              Done
            </button>
          </footer>
        </section>
      </div>
    </Modal>
  );
}
