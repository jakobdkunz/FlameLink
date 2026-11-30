import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const canvasRoot = path.resolve(root, '../CanvasLMS/canvas-lms');
const source = path.join(root, 'canvas-theme/liberty-inspired.css');
const destination = path.join(canvasRoot, 'public/flamelink-canvas-theme.css');
const scriptSource = path.join(root, 'canvas-theme/liberty-inspired.js');
const scriptDestination = path.join(canvasRoot, 'public/flamelink-canvas-theme.js');
const rubyBin = '/opt/homebrew/opt/ruby@3.4/bin';

if (!fs.existsSync(path.join(canvasRoot, 'app/models/brand_config.rb'))) {
  throw new Error(`Local Canvas checkout not found at ${canvasRoot}`);
}

const css = fs.readFileSync(source);
const script = fs.readFileSync(scriptSource);
fs.copyFileSync(source, destination);
fs.copyFileSync(scriptSource, scriptDestination);
const version = crypto.createHash('sha256').update(css).digest('hex').slice(0, 12);
const scriptVersion = crypto.createHash('sha256').update(script).digest('hex').slice(0, 12);
const url = `https://localhost:3000/flamelink-canvas-theme.css?v=${version}`;
const scriptUrl = `https://localhost:3000/flamelink-canvas-theme.js?v=${scriptVersion}`;
const result = spawnSync(
  'bundle',
  ['exec', 'rails', 'runner', path.join(root, 'scripts/apply-local-canvas-theme.rb'), url, scriptUrl],
  {
    cwd: canvasRoot,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${rubyBin}:${process.env.PATH ?? ''}` },
  },
);

if (result.error) throw result.error;
if (result.status !== 0) {
  throw new Error(result.stderr.trim() || result.stdout.trim() || 'Could not apply Canvas theme');
}

process.stdout.write(result.stdout.trim() + '\n');
