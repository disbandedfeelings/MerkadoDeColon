// Smoothed camera in world pixels (tile * TILE).
export class Camera {
  x = 0;
  y = 0;
  zoom = 1.4;
  targetZoom = 1.4;
  shake = 0;
  private shakeX = 0;
  private shakeY = 0;
  viewW = 800;
  viewH = 600;
  bounds = { w: 1000, h: 1000 };

  follow(tx: number, ty: number, snap = false): void {
    const k = snap ? 1 : 0.12;
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;
    this.zoom += (this.targetZoom - this.zoom) * 0.2;
    this.clamp();
  }

  clamp(): void {
    const hw = this.viewW / 2 / this.zoom;
    const hh = this.viewH / 2 / this.zoom;
    if (this.bounds.w <= hw * 2) this.x = this.bounds.w / 2;
    else this.x = Math.min(Math.max(this.x, hw), this.bounds.w - hw);
    if (this.bounds.h <= hh * 2) this.y = this.bounds.h / 2;
    else this.y = Math.min(Math.max(this.y, hh), this.bounds.h - hh);
  }

  addZoom(steps: number): void {
    this.targetZoom = Math.min(2, Math.max(1, this.targetZoom - steps * 0.1));
  }

  updateShake(dt: number, rand: () => number): void {
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2);
      const m = this.shake * 8;
      this.shakeX = (rand() - 0.5) * m;
      this.shakeY = (rand() - 0.5) * m;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  /** Top-left of view in world px. */
  get left(): number {
    return this.x - this.viewW / 2 / this.zoom + this.shakeX;
  }
  get top(): number {
    return this.y - this.viewH / 2 / this.zoom + this.shakeY;
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: this.left + sx / this.zoom, y: this.top + sy / this.zoom };
  }
  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return { x: (wx - this.left) * this.zoom, y: (wy - this.top) * this.zoom };
  }
}
