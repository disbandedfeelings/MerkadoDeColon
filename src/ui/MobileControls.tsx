import { useRef } from 'react';
import { useStore } from '../state/store';
import type { Input } from '../engine/input';

export function MobileControls(props: { input: Input }) {
  const prompt = useStore((s) => s.snap?.prompt ?? null);
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const move = (cx: number, cy: number) => {
    const el = base.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let dx = (cx - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (cy - (r.top + r.height / 2)) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    props.input.joy = { x: Math.abs(dx) < 0.15 ? 0 : dx, y: Math.abs(dy) < 0.15 ? 0 : dy };
    if (knob.current) knob.current.style.transform = `translate(${dx * 34}px, ${dy * 34}px)`;
  };
  const end = () => {
    props.input.joy = { x: 0, y: 0 };
    if (knob.current) knob.current.style.transform = 'translate(0,0)';
  };
  return (
    <div className="mobile">
      <div
        ref={base}
        className="joy"
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          move(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => e.buttons && move(e.clientX, e.clientY)}
        onPointerUp={end}
        onPointerCancel={end}
        aria-label="Joystick"
      >
        <div ref={knob} className="knob" />
      </div>
      <button
        className="ebtn"
        aria-label={prompt ?? 'Interact'}
        onPointerDown={() => {
          props.input.touchE = true;
          props.input.touchEPressed = true;
        }}
        onPointerUp={() => (props.input.touchE = false)}
        onPointerLeave={() => (props.input.touchE = false)}
      >
        E
      </button>
    </div>
  );
}
