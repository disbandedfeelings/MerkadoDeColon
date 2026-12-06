// Zustand store: a throttled (10 Hz) snapshot of the sim plus UI state.
import { create } from 'zustand';
import type { Sim, Snapshot } from '../sim/sim';
import type { Command, CommandResult } from '../sim/commands';
import type { PanelId } from '../sim/entities';
import type { CustomizeCategory } from '../data/furniture';

/** The live simulation (owned by App). UI reads snapshots and dispatches commands. */
export const game: { sim: Sim | null; panTo?: (x: number, y: number) => void; resetSave?: () => void; importSave?: (json: string) => string | null; exportSave?: () => string } = {
  sim: null,
};

export function dispatch(cmd: Command): CommandResult {
  if (!game.sim) return { ok: false, msg: 'Game not ready' };
  return game.sim.dispatch(cmd);
}

export interface CustomizeState {
  open: boolean;
  category: CustomizeCategory;
  selected: string | null;
  rot: 0 | 1 | 2 | 3;
  removeMode: boolean;
}

/** Photo mode (P, 3D view): free camera, depth of field, no HUD; the sim is paused. */
export interface PhotoState {
  open: boolean;
  /** Field of view (degrees). */
  fov: number;
  exposure: number;
  /** Depth-of-field strength 0..1 (0 = sharp). */
  blur: number;
}

export interface UIState {
  snap: Snapshot | null;
  panel: PanelId | null;
  panelData?: string;
  customize: CustomizeState;
  railOpen: boolean;
  fading: boolean;
  photo: PhotoState;
  setPhoto: (p: Partial<PhotoState>) => void;
  setSnap: (s: Snapshot) => void;
  openPanel: (p: PanelId, data?: string) => void;
  closePanel: () => void;
  setCustomize: (c: Partial<CustomizeState>) => void;
  toggleRail: () => void;
  setFading: (f: boolean) => void;
}

/** Panels that pause the simulation while open. Customize does NOT pause. */
export const BLOCKING_PANELS: PanelId[] = ['shop', 'menu', 'index', 'puwesto', 'settings', 'code', 'stall', 'storage', 'wardrobe', 'tablecustomize', 'summary'];

export const useStore = create<UIState>((set) => ({
  snap: null,
  panel: null,
  panelData: undefined,
  customize: { open: false, category: 'Tables', selected: null, rot: 0, removeMode: false },
  railOpen: true,
  fading: false,
  photo: { open: false, fov: 50, exposure: 1.05, blur: 0.4 },
  setPhoto: (p) => set((s) => ({ photo: { ...s.photo, ...p } })),
  setSnap: (snap) => set({ snap }),
  openPanel: (panel, panelData) => set({ panel, panelData }),
  closePanel: () => set({ panel: null, panelData: undefined }),
  setCustomize: (c) => set((s) => ({ customize: { ...s.customize, ...c } })),
  toggleRail: () => set((s) => ({ railOpen: !s.railOpen })),
  setFading: (fading) => set({ fading }),
}));
