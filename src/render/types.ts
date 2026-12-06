// What the app needs from a world renderer. Implemented by the 2D sprite renderer
// (render/renderer.ts) and the three.js renderer (render/three/Renderer3D.ts).
import type { Vec2 } from '../types';

export interface Ghost {
  defId: string;
  tile: Vec2;
  rot: 0 | 1 | 2 | 3;
  valid: boolean;
  reason?: string;
}

export interface WorldRenderer {
  ghost: Ghost | null;
  removeHover: number | null;
  customizeOpen: boolean;
  showPads: boolean;
  hidePrompt: boolean;
  fade: number;
  /** Fetch art (sprite atlas / 3D kit). The renderer draws fallbacks until it arrives. */
  load(base: string): Promise<void>;
  resize(w: number, h: number, dpr: number): void;
  render(alpha: number, frameDt: number): void;
  /** Screen CSS px -> world tile coordinates on the ground. */
  screenToWorld(sx: number, sy: number): Vec2;
  addZoom(steps: number): void;
  /** Turn input (x right, y back; length <= 1) into map movement. The 3D street camera
   * makes it camera-relative; the 2D view returns it unchanged. */
  moveBasis(x: number, y: number): Vec2;
  /** Orbit the camera by a drag of (dx, dy) CSS px. No-op in 2D. */
  orbit(dx: number, dy: number): void;
  /** Switch between the street camera and the overhead view. No-op in 2D. */
  toggleView(): void;
  /** Where the street sounds are heard from: map position and facing (0 = north). */
  listener(): { x: number; y: number; yaw: number };
  panTo(x: number, y: number): void;
  dispose(): void;
}
