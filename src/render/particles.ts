// Pooled particles: charcoal smoke, sizzle, coins, confetti, munching, dust.
import { TILE } from '../world/tiles';

export type ParticleKind = 'smoke' | 'sizzle' | 'coins' | 'confetti' | 'munch' | 'dust';

interface P {
  alive: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  rot: number;
}

const CONFETTI = ['#FF3D9A', '#3DB5FF', '#FFD23D', '#34C759', '#F08A24', '#FFF8E7'];

export class Particles {
  private pool: P[] = [];
  private cursor = 0;
  constructor(size = 700) {
    for (let i = 0; i < size; i++)
      this.pool.push({ alive: false, kind: 'smoke', x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, color: '#fff', rot: 0 });
  }

  /** Spawn at a world tile position. */
  emit(kind: ParticleKind, tx: number, ty: number, n = 1): void {
    for (let i = 0; i < n; i++) {
      const p = this.pool[this.cursor] as P;
      this.cursor = (this.cursor + 1) % this.pool.length;
      p.alive = true;
      p.kind = kind;
      p.x = tx * TILE + (Math.random() - 0.5) * 10;
      p.y = ty * TILE + (Math.random() - 0.5) * 6;
      p.rot = Math.random() * 6;
      switch (kind) {
        case 'smoke':
          p.vx = (Math.random() - 0.3) * 8;
          p.vy = -14 - Math.random() * 10;
          p.max = 2.2 + Math.random();
          p.size = 4 + Math.random() * 3;
          p.color = Math.random() < 0.5 ? '#6E6E6E' : '#8C8C8C';
          break;
        case 'sizzle':
          p.vx = (Math.random() - 0.5) * 50;
          p.vy = -30 - Math.random() * 30;
          p.max = 0.4;
          p.size = 1.5;
          p.color = '#FFD23D';
          break;
        case 'coins':
          p.vx = (Math.random() - 0.5) * 70;
          p.vy = -80 - Math.random() * 50;
          p.max = 1;
          p.size = 3;
          p.color = '#FFD23D';
          break;
        case 'confetti':
          p.vx = (Math.random() - 0.5) * 140;
          p.vy = -110 - Math.random() * 80;
          p.max = 1.6;
          p.size = 2.5;
          p.color = CONFETTI[Math.floor(Math.random() * CONFETTI.length)] as string;
          break;
        case 'munch':
          p.vx = (Math.random() - 0.5) * 30;
          p.vy = -20 - Math.random() * 20;
          p.max = 0.5;
          p.size = 1.6;
          p.color = '#E8C48A';
          break;
        case 'dust':
          p.vx = (Math.random() - 0.5) * 60;
          p.vy = -10 - Math.random() * 15;
          p.max = 0.6;
          p.size = 3;
          p.color = '#CFC4B0';
          break;
      }
      p.life = p.max;
    }
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        continue;
      }
      if (p.kind === 'coins' || p.kind === 'confetti' || p.kind === 'munch' || p.kind === 'sizzle') p.vy += 260 * dt;
      if (p.kind === 'smoke') {
        p.size += dt * 5;
        p.vx += 6 * dt;
      }
      if (p.kind === 'confetti') p.vx *= 0.98;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += dt * 6;
    }
  }

  /** Draw through a projection (3D view): world px -> screen point and size scale, or null to skip. */
  drawWith(ctx: CanvasRenderingContext2D, proj: (x: number, y: number) => { x: number; y: number; k: number } | null): void {
    for (const p of this.pool) {
      if (!p.alive) continue;
      const s = proj(p.x, p.y);
      if (!s) continue;
      const a = Math.max(0, p.life / p.max);
      const size = p.size * s.k;
      ctx.globalAlpha = p.kind === 'smoke' ? a * 0.45 : a;
      ctx.fillStyle = p.color;
      if (p.kind === 'confetti') {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-size, -size / 2, size * 2, size);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(s.x, s.y, size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (const p of this.pool) {
      if (!p.alive) continue;
      const a = Math.max(0, p.life / p.max);
      ctx.globalAlpha = p.kind === 'smoke' ? a * 0.45 : a;
      ctx.fillStyle = p.color;
      if (p.kind === 'confetti') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size, -p.size / 2, p.size * 2, p.size);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}
