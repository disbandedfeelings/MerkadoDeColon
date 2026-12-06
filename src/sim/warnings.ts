// Toast queue: red warnings (stack up to 3, 4 s), yellow system lines, green banners.
import type { Toast, ToastKind } from './entities';

export class Warnings {
  toasts: Toast[] = [];
  private seq = 1;
  private lastByKey = new Map<string, number>();

  push(kind: ToastKind, text: string, now: number, opts: { key?: string; cooldown?: number; duration?: number } = {}): boolean {
    const key = opts.key ?? `${kind}:${text}`;
    const cd = opts.cooldown ?? 0;
    const last = this.lastByKey.get(key);
    if (last !== undefined && now - last < cd) return false;
    this.lastByKey.set(key, now);
    this.toasts.push({ id: this.seq++, kind, text, until: now + (opts.duration ?? 4) });
    const reds = this.toasts.filter((t) => t.kind === 'red');
    if (reds.length > 3) {
      const drop = reds[0];
      this.toasts = this.toasts.filter((t) => t !== drop);
    }
    if (this.toasts.length > 8) this.toasts.shift();
    return true;
  }

  update(now: number): void {
    this.toasts = this.toasts.filter((t) => t.until > now);
  }
}
