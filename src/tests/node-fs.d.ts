// The one Node API the tests use (reading the built kit.glb), typed without @types/node.
declare module 'node:fs' {
  export function readFileSync(path: URL | string): Uint8Array;
}
