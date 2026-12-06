// Focus-trapped modal shell shared by all blocking panels. The header is a cream
// "sign plate" with a pinstripe in the panel's accent colour.
import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react';
import { Icon, type IconName } from './Icons';

export function Modal(props: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  /** Pinstripe colour on the header plate. */
  accent?: string;
  /** Small caps line above the title. */
  kicker?: string;
  icon?: IconName;
  /** Extra text at the right of the header plate. */
  aside?: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const prev = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(el?.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? []).filter(
        (x) => !x.hasAttribute('disabled'),
      );
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        props.onClose();
      } else if (e.key === 'Tab') {
        const f = focusables();
        if (f.length === 0) return;
        const first = f[0] as HTMLElement;
        const last = f[f.length - 1] as HTMLElement;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
        e.stopPropagation();
      }
    };
    el?.addEventListener('keydown', onKey);
    return () => {
      el?.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const cls = ['modal', props.wide ? 'wide' : '', props.className ?? ''].filter(Boolean).join(' ');
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div
        ref={ref}
        className={cls}
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        style={props.accent ? ({ ['--accent' as string]: props.accent } as CSSProperties) : undefined}
      >
        <div className="modal-head">
          {props.icon && <Icon name={props.icon} size={32} className="head-icon" />}
          <div className="head-titles">
            <span className="head-kicker">{props.kicker ?? 'Merkado de Colon'}</span>
            <h2>{props.title}</h2>
          </div>
          <span className="head-aside">{props.aside}</span>
          <button className="btn-x" aria-label="Close" onClick={props.onClose}>
            <Icon name="close" size={18} strokeWidth={3} />
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
      </div>
    </div>
  );
}
