// Runs the Blender generators headless:
//   npm run sprites [-- --only char_]   build_sprites.py -> public/sprites (2D atlas)
//   npm run models                       build_models.py  -> public/models/kit.glb (3D kit)
// Finds Blender via $BLENDER, PATH, or the default Windows/macOS/Linux install folders.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');

function findBlender() {
  if (process.env.BLENDER && existsSync(process.env.BLENDER)) return process.env.BLENDER;
  const candidates = [];
  if (process.platform === 'win32') {
    const base = 'C:\\Program Files\\Blender Foundation';
    if (existsSync(base)) {
      for (const d of readdirSync(base).sort().reverse()) candidates.push(join(base, d, 'blender.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Blender.app/Contents/MacOS/Blender');
  } else {
    candidates.push('/usr/bin/blender', '/snap/bin/blender', '/usr/local/bin/blender');
  }
  for (const c of candidates) if (existsSync(c)) return c;
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['blender'], { encoding: 'utf8' });
  const hit = which.stdout?.split(/\r?\n/).find((l) => l.trim());
  return hit?.trim() || null;
}

const blender = findBlender();
if (!blender) {
  console.error('Blender not found. Install Blender 4.2+ or set BLENDER=/path/to/blender.');
  console.error('The game still runs without sprites: it falls back to canvas-drawn art.');
  process.exit(1);
}

const extra = process.argv.slice(2);
const models = extra[0] === 'models';
const args = [
  '-b', '--factory-startup', '--python-exit-code', '1',
  '-P', join(here, models ? 'build_models.py' : 'build_sprites.py'),
  '--', ...(models ? ['--glb', join(root, 'public', 'models', 'kit.glb'), ...extra.slice(1)] : ['--out', join(root, 'public', 'sprites'), ...extra]),
];
console.log(`Using ${blender}`);
const res = spawnSync(blender, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const out = `${res.stdout ?? ''}${res.stderr ?? ''}`;
const summary = out.split(/\r?\n/).find((l) => l.startsWith('@@JSON@@'));
if (res.status !== 0 || !summary) {
  console.error(out.split(/\r?\n/).slice(-40).join('\n'));
  process.exit(res.status || 1);
}
console.log(JSON.parse(summary.slice(8)));
// Quantize the fresh kit (about 40% smaller; the game unpacks it on load).
if (models) {
  const glb = args[args.indexOf('--glb') + 1];
  const packed = spawnSync(process.execPath, [join(here, 'pack-glb.mjs'), glb], { cwd: root, encoding: 'utf8' });
  process.stdout.write(packed.stdout ?? '');
  if (packed.status !== 0) {
    console.error(packed.stderr);
    process.exit(packed.status || 1);
  }
}
