import { describe, expect, it } from 'vitest';
import { migrate } from '../state/save';
import { defaultSettings, newSave } from '../sim/sim';

describe('settings migration', () => {
  it('fills the new sound, graphics and camera settings with defaults', () => {
    const base = newSave(11);
    const old = { master: 0.8, music: 0.5, sfx: 0.9, language: 'en', lighting: true, view3d: true };
    const s = migrate({ ...base, settings: old }).settings;
    const d = defaultSettings();
    expect(s.ambience).toBe(d.ambience);
    expect(s.graphics).toBe('auto');
    expect(s.fov).toBe(58);
    expect(s.lookSpeed).toBe(1);
    expect(s.invertY).toBe(false);
    expect(s.headBob).toBe(false);
    expect(s.master).toBe(0.8);
  });

  it('clamps and fixes junk values', () => {
    const base = newSave(12);
    const s = migrate({ ...base, settings: { ...base.settings, ambience: 7, graphics: 'ultra', fov: 140, lookSpeed: 0, invertY: 'yes', headBob: 1 } }).settings;
    expect(s.ambience).toBe(1);
    expect(s.graphics).toBe('auto');
    expect(s.fov).toBe(75);
    expect(s.lookSpeed).toBe(0.3);
    expect(s.invertY).toBe(false);
    expect(s.headBob).toBe(false);
  });

  it('keeps valid choices', () => {
    const base = newSave(13);
    const s = migrate({ ...base, settings: { ...base.settings, graphics: 'low', fov: 66, lookSpeed: 1.8, invertY: true, headBob: true, ambience: 0.3 } }).settings;
    expect(s).toMatchObject({ graphics: 'low', fov: 66, lookSpeed: 1.8, invertY: true, headBob: true, ambience: 0.3 });
  });
});
