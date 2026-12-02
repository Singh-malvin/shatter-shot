import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

// Copy HavokPhysics.wasm into public/wasm/ so Vite serves & bundles it cleanly under any base path.
const wasmSrc = resolve(rootDir, 'node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm');
const wasmDestDir = resolve(rootDir, 'public/wasm');
const wasmDest = resolve(wasmDestDir, 'HavokPhysics.wasm');

if (!existsSync(wasmSrc)) {
  console.error(`[copy-wasm] Missing ${wasmSrc}. Run npm install first.`);
  process.exit(1);
}

mkdirSync(wasmDestDir, { recursive: true });
copyFileSync(wasmSrc, wasmDest);
console.log('[copy-wasm] Copied HavokPhysics.wasm to public/wasm/');
