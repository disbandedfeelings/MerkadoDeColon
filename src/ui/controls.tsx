// Form rows for settings-style panels: slider, switch and segmented control,
// each a labelled card row ("Neon Sari-Sari" kit).
import type { ReactNode } from 'react';

function RowText(props: { title: string; hint?: string }) {
  return (
    <span className="row-text">
      <span className="row-title">{props.title}</span>
      {props.hint && <span className="row-hint">{props.hint}</span>}
    </span>
  );
}

export function SliderRow(props: {
  title: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  const p = ((props.value - props.min) / (props.max - props.min)) * 100;
  return (
    <label className={`card-row slider-row ${props.disabled ? 'is-disabled' : ''}`}>
      <RowText title={props.title} hint={props.hint} />
      <input
        className="mk-range"
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        disabled={props.disabled}
        style={{ ['--p' as string]: `${Math.max(0, Math.min(100, p))}%` }}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      <span className="value-chip">{props.format(props.value)}</span>
    </label>
  );
}

export function SwitchRow(props: { title: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`card-row switch-row ${props.disabled ? 'is-disabled' : ''}`}>
      <RowText title={props.title} hint={props.hint} />
      <input className="mk-switch" type="checkbox" role="switch" checked={props.checked} disabled={props.disabled} onChange={(e) => props.onChange(e.target.checked)} />
    </label>
  );
}

export function Segmented<T extends string>(props: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={props.value === o.value}
          className={`seg ${props.value === o.value ? 'on' : ''}`}
          disabled={props.disabled}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function FieldRow(props: { title: string; hint?: string; children: ReactNode; stacked?: boolean }) {
  return (
    <div className={`card-row field-row ${props.stacked ? 'stacked' : ''}`}>
      <RowText title={props.title} hint={props.hint} />
      {props.children}
    </div>
  );
}

export function Keys(props: { keys: string[] }) {
  return (
    <span className="keys">
      {props.keys.map((k) => (
        <kbd key={k} className="keycap">
          {k}
        </kbd>
      ))}
    </span>
  );
}
