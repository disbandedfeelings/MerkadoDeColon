import { useStore } from '../state/store';

export function Toasts() {
  const toasts = useStore((s) => s.snap?.toasts ?? []);
  const reds = toasts.filter((t) => t.kind === 'red').slice(-3);
  const others = toasts.filter((t) => t.kind !== 'red').slice(-3);
  return (
    <div className="toasts" aria-live="polite">
      {reds.map((t) => (
        <div key={t.id} className="toast red">
          {t.text}
        </div>
      ))}
      {others.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
