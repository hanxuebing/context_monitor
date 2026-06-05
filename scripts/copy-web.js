import { cpSync, mkdirSync, rmSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const src = resolve(root, 'packages/web/dist');
const dest = resolve(root, 'packages/server/public');

if (!existsSync(src)) {
  console.error('[copy-web] packages/web/dist not found. Run web build first.');
  process.exit(1);
}

if (existsSync(dest)) {
  rmSync(dest, { recursive: true });
}
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
console.log('[copy-web] Copied web dist → server/public');
