// Copies MediaPipe wasm files from node_modules into public/ so they are self-hosted (venue Wi-Fi is unreliable).
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '../node_modules/@mediapipe/tasks-vision/wasm');
const dst = resolve(here, '../public/mediapipe/wasm');
if (existsSync(src)) { mkdirSync(dst, { recursive: true }); cpSync(src, dst, { recursive: true }); }
