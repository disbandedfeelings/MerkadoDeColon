// Fixed-timestep loop: 60 Hz updates, max 5 steps per frame, interpolated render.
export const STEP = 1 / 60;
export const MAX_STEPS = 5;

export class GameLoop {
  paused = false;
  private acc = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  constructor(
    private update: (dt: number) => void,
    private render: (alpha: number, frameDt: number) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const frame = (now: number) => {
      if (!this.running) return;
      let dt = (now - this.last) / 1000;
      this.last = now;
      if (dt > 0.25) dt = 0.25;
      const hidden = typeof document !== 'undefined' && document.hidden;
      if (!this.paused && !hidden) {
        this.acc += dt;
        let steps = 0;
        while (this.acc >= STEP && steps < MAX_STEPS) {
          this.update(STEP);
          this.acc -= STEP;
          steps++;
        }
        if (steps === MAX_STEPS) this.acc = 0;
      } else {
        this.acc = 0;
      }
      this.render(this.acc / STEP, dt);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}
