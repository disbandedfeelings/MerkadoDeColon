// App shell: owns the canvas, the simulation, the loop and the HUD.
import { useEffect, useRef, useState } from 'react';
import { AudioEngine } from './engine/audio';
import { SpatialAudio } from './engine/spatial';
import { gatherEmitters } from './render/soundscape';
import { GameLoop } from './engine/loop';
import { Input } from './engine/input';
import type { DistrictId } from './types';
import { FURNITURE_BY_ID, footprint } from './data/furniture';
import { Renderer } from './render/renderer';
import { Renderer3D, webglAvailable } from './render/three/Renderer3D';
import type { WorldRenderer } from './render/types';
import { Sim, newSave } from './sim/sim';
import { checkPlacement } from './sim/placement';
import { BLOCKING_PANELS, game, useStore } from './state/store';
import { clearSave, deserialize, loadSave, serialize, writeSave } from './state/save';
import { Hud } from './ui/Hud';
import { PhotoBar } from './ui/PhotoBar';

export const GAME_TITLE = 'Merkado de Colon';

/** The running sim, handed across a restart that only swaps the renderer (2D/3D switch). */
let carrySim: Sim | null = null;

interface Runtime {
  sim: Sim;
  renderer: WorldRenderer;
  loop: GameLoop;
  timers: number[];
  off: (() => void)[];
}

export function App() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const rt = useRef<Runtime | null>(null);
  const [input] = useState(() => new Input());
  const [audio] = useState(() => new AudioEngine());
  const [spatial] = useState(() => new SpatialAudio(audio));
  const [touch] = useState(() => typeof window !== 'undefined' && ('ontouchstart' in window || window.matchMedia('(pointer: coarse)').matches));
  const [bootKey, setBootKey] = useState(0);
  const [view3d, setView3d] = useState(false);
  const photoOpen = useStore((s) => s.photo.open);

  useEffect(() => {
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !overlay || !wrap) return;
    let sim: Sim;
    if (carrySim) {
      sim = carrySim;
      carrySim = null;
    } else sim = new Sim(loadSave() ?? newSave((Date.now() % 1_000_000_007) >>> 0));
    // 3D (three.js + the Blender kit) unless switched off in Settings or WebGL is missing.
    const use3d = sim.settings.view3d && webglAvailable();
    let renderer: WorldRenderer;
    try {
      renderer = use3d ? new Renderer3D(canvas, overlay, sim) : new Renderer(canvas, sim);
    } catch (e) {
      console.warn('3D view failed to start; using the 2D view.', e);
      renderer = new Renderer(canvas, sim);
    }
    const is3d = renderer instanceof Renderer3D;
    setView3d(is3d);
    if (renderer instanceof Renderer3D) renderer.onBoom = (x, y, h) => spatial.boom(x, y, h);
    void renderer.load(import.meta.env.BASE_URL);
    game.sim = sim;
    if (import.meta.env.DEV) (window as unknown as { __spatial?: SpatialAudio }).__spatial = spatial;
    game.panTo = (x, y) => renderer.panTo(x, y);
    const store = useStore.getState();
    store.closePanel();
    store.setCustomize({ open: false, selected: null, removeMode: false });

    const off: (() => void)[] = [];
    off.push(sim.events.on('sfx', (n) => audio.play(n)));
    off.push(
      sim.events.on('panel', (p) => {
        useStore.getState().openPanel(p.id, p.data);
        audio.play('click');
      }),
    );
    off.push(
      sim.events.on('customize', () => {
        useStore.getState().setCustomize({ open: true, category: sim.tutorialStep === 2 ? 'Appliances' : 'Tables' });
        sim.dispatch({ t: 'customizeSession', open: true });
      }),
    );
    off.push(sim.events.on('dayEnd', () => writeSave(sim.toSave())));

    const placeAt = (sx: number, sy: number, click: boolean) => {
      const st = useStore.getState();
      const cz = st.customize;
      renderer.ghost = null;
      renderer.removeHover = null;
      if (!cz.open || sim.player.district !== 'eatery' || !input.mouse.inside) return;
      const w = renderer.screenToWorld(sx, sy);
      if (cz.removeMode) {
        const f = sim.furnitureAtTile(Math.floor(w.x), Math.floor(w.y));
        renderer.removeHover = f?.id ?? null;
        if (click && f) sim.dispatch({ t: 'remove', furnitureId: f.id });
        return;
      }
      if (!cz.selected) return;
      const def = FURNITURE_BY_ID[cz.selected];
      if (!def) return;
      const fp = footprint(def, cz.rot);
      const tile = { x: Math.floor(w.x - fp.w / 2 + 0.5), y: Math.floor(w.y - fp.h / 2 + 0.5) };
      const res = checkPlacement(sim.placementCtx(), def.id, tile, cz.rot);
      renderer.ghost = { defId: def.id, tile, rot: cz.rot, valid: res.ok, reason: res.ok ? undefined : res.reason };
      if (click) {
        const r = sim.dispatch({ t: 'place', defId: def.id, x: tile.x, y: tile.y, rot: cz.rot });
        if (r.ok && (sim.inventory[def.id] ?? 0) <= 0) useStore.getState().setCustomize({ selected: null });
      }
    };

    const loop = new GameLoop(
      (dt) => sim.update(dt),
      (alpha, frameDt) => {
        const st = useStore.getState();
        const blocking = st.panel !== null && BLOCKING_PANELS.includes(st.panel);
        const r3 = renderer instanceof Renderer3D ? renderer : null;
        // Photo mode: the sim pauses and the keys fly a free camera instead.
        if (r3 && st.photo.open) {
          loop.paused = true;
          input.enabled = true;
          r3.setPhoto(true);
          r3.photoParams(st.photo.fov, st.photo.exposure, st.photo.blur);
          const raw = input.moveVector();
          r3.photoMove(raw.x, raw.y, (input.isDown(' ') ? 1 : 0) - (input.isDown('shift') ? 1 : 0), frameDt, input.isDown('control'));
          if (input.drag.x || input.drag.y) r3.photoLook(input.drag.x, input.drag.y);
          if (input.wasPressed('enter')) r3.savePhoto();
          if (input.wasPressed('p') || input.wasPressed('escape')) st.setPhoto({ open: false });
          input.endFrame();
          renderer.render(alpha, 0);
          return;
        }
        r3?.setPhoto(false);
        loop.paused = blocking || st.fading;
        // Any key or click skips the day-start fly-in.
        if (r3?.introPlaying && input.anyPressed()) r3.skipIntro();
        if (r3 && !blocking && !st.customize.open && input.wasPressed('p')) st.setPhoto({ open: true });
        // Frame input.
        input.enabled = !blocking;
        const raw = input.moveVector();
        const mv = renderer.moveBasis(raw.x, raw.y);
        sim.dispatch({ t: 'move', x: mv.x, y: mv.y });
        // Drag (mouse or touch) to look around; Q / R turn the camera from the keyboard.
        if (!st.customize.open) {
          const turn = (input.isDown('q') ? -1 : 0) + (input.isDown('r') ? 1 : 0);
          if (input.drag.x || input.drag.y || turn) renderer.orbit(input.drag.x + turn * frameDt * 260, input.drag.y);
          if (input.wasPressed('v')) renderer.toggleView();
        }
        if (input.interactPressed()) sim.dispatch({ t: 'interact' });
        sim.dispatch({ t: 'holdInteract', held: input.interactHeld() });
        if (input.wasPressed('b') && sim.player.district === 'eatery') toggleCustomize();
        if (input.wasPressed('m') && sim.tutorialStep >= 4) st.openPanel('menu');
        if (input.wasPressed('tab')) st.toggleRail();
        if (input.wasPressed('escape')) {
          if (st.customize.open) toggleCustomize();
          else st.openPanel('settings');
        }
        if (input.wasPressed('r') && st.customize.open) st.setCustomize({ rot: ((st.customize.rot + 1) % 4) as 0 | 1 | 2 | 3 });
        if (input.wasPressed('z') && (input.isDown('control') || input.isDown('meta')) && st.customize.open) sim.dispatch({ t: 'undo' });
        if (input.wheel) renderer.addZoom(input.wheel);
        // Switching the view in Settings restarts the renderer on a fresh canvas.
        if (sim.settings.view3d !== is3d && (is3d || webglAvailable()) && !carrySim) {
          writeSave(sim.toSave());
          carrySim = sim;
          setBootKey((k) => k + 1);
        }
        if (st.customize.open && sim.player.district !== 'eatery') toggleCustomize();
        const click = input.clicks.find((c) => c.button === 0);
        placeAt(click?.x ?? input.mouse.x, click?.y ?? input.mouse.y, !!click);
        renderer.customizeOpen = st.customize.open;
        renderer.showPads = sim.tutorialStep <= 2;
        renderer.hidePrompt = blocking;
        input.endFrame();
        renderer.render(alpha, loop.paused ? 0 : frameDt);
        // Street sounds follow the camera (3D) or the player (2D).
        const ear = renderer.listener();
        spatial.listener(ear.x, ear.y, ear.yaw);
        spatial.update(frameDt);
      },
    );

    const toggleCustomize = () => {
      const st = useStore.getState();
      const open = !st.customize.open;
      st.setCustomize({ open, selected: null, removeMode: false });
      sim.dispatch({ t: 'customizeSession', open });
      audio.play('click');
    };

    const resize = () => {
      const r = wrap.getBoundingClientRect();
      renderer.resize(r.width, r.height, Math.min(2, window.devicePixelRatio || 1));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    off.push(() => ro.disconnect());
    input.attach(canvas);
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    off.push(() => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    });

    const timers: number[] = [];
    timers.push(
      window.setInterval(() => {
        useStore.getState().setSnap(sim.snapshot());
        audio.setVolumes(sim.settings.master, sim.settings.music, sim.settings.sfx);
        // The night market is louder: the crowd bed and street sounds swell after dark.
        const night = sim.clock.darkness();
        audio.setCrowdLevel((sim.player.district === 'grocery' ? sim.clock.crowdDensity() : 0.3) * (0.75 + 0.35 * night));
        audio.setAmbience(sim.settings.ambience * (0.8 + 0.25 * night));
        spatial.setEmitters(gatherEmitters(sim, sim.districts[sim.player.district]));
        const dist = sim.districts[sim.player.district];
        // Indoors the rain is a muffled patter on the roof.
        spatial.setRain(sim.rain() * (dist.id === 'home' || dist.id === 'shop' ? 0.35 : 1));
      }, 100),
    );
    timers.push(
      window.setInterval(() => {
        if (!loop.paused && !document.hidden) writeSave(sim.toSave());
      }, 20000),
    );
    const onUnload = () => writeSave(sim.toSave());
    window.addEventListener('beforeunload', onUnload);
    off.push(() => window.removeEventListener('beforeunload', onUnload));

    game.exportSave = () => serialize(sim.toSave());
    game.importSave = (json) => {
      try {
        const s = deserialize(json);
        writeSave(s);
        setBootKey((k) => k + 1);
        return null;
      } catch (e) {
        return `Import failed: ${(e as Error).message}`;
      }
    };
    game.resetSave = () => {
      clearSave();
      window.removeEventListener('beforeunload', onUnload);
      setBootKey((k) => k + 1);
    };

    useStore.getState().setSnap(sim.snapshot());
    loop.start();
    rt.current = { sim, renderer, loop, timers, off };
    return () => {
      loop.stop();
      for (const t of timers) window.clearInterval(t);
      for (const f of off) f();
      input.dispose();
      renderer.dispose();
      spatial.setEmitters([]);
      spatial.setRain(0);
      sim.events.clear();
      game.sim = null;
    };
  }, [bootKey, audio, input, spatial]);

  const teleport = (d: DistrictId) => {
    const st = useStore.getState();
    if (st.fading) return;
    st.setFading(true);
    st.setCustomize({ open: false, selected: null, removeMode: false });
    window.setTimeout(() => {
      rt.current?.sim.dispatch({ t: 'teleport', district: d });
      window.setTimeout(() => useStore.getState().setFading(false), 150);
    }, 300);
  };

  const closeCustomize = () => {
    useStore.getState().setCustomize({ open: false, selected: null, removeMode: false });
    rt.current?.sim.dispatch({ t: 'customizeSession', open: false });
  };

  const ackDay = () => {
    const sim = rt.current?.sim;
    if (!sim) return;
    sim.dispatch({ t: 'ackDaySummary' });
    useStore.getState().closePanel();
    writeSave(sim.toSave());
  };

  return (
    <div className="app">
      <div ref={wrapRef} className="stage">
        {/* Keyed by boot: a canvas holding a 2D context cannot later give a WebGL one. */}
        <canvas key={`world-${bootKey}`} ref={canvasRef} className="world" aria-label={`${GAME_TITLE} game world`} tabIndex={0} />
        <canvas key={`overlay-${bootKey}`} ref={overlayRef} className="world-overlay" aria-hidden="true" style={{ display: view3d ? 'block' : 'none' }} />
      </div>
      <div className={photoOpen ? 'hud-hidden' : undefined}>
        <Hud onTeleport={teleport} input={input} touch={touch} onCloseCustomize={closeCustomize} onAckDay={ackDay} />
      </div>
      {photoOpen && view3d && (
        <PhotoBar
          onSave={() => {
            const r = rt.current?.renderer;
            if (r instanceof Renderer3D) r.savePhoto();
          }}
          onClose={() => useStore.getState().setPhoto({ open: false })}
        />
      )}
    </div>
  );
}
