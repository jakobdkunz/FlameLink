import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const attendanceRoot = path.resolve(root, '..');
const canvasRoot = path.join(attendanceRoot, 'CanvasLMS', 'canvas-lms');
const certificate = path.join(attendanceRoot, '.certs', 'localhost.pem');
const certificateKey = path.join(attendanceRoot, '.certs', 'localhost-key.pem');
const rubyBin = '/opt/homebrew/opt/ruby@3.4/bin';
const lockFile = path.join(os.tmpdir(), `flamelink-canvas-lti-${process.getuid?.() ?? 'user'}.pid`);
const children = [];

function requirePath(target, label) {
  if (!fs.existsSync(target)) {
    throw new Error(`${label} not found at ${target}`);
  }
}

function processIsRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireLock() {
  if (fs.existsSync(lockFile)) {
    const pid = Number(fs.readFileSync(lockFile, 'utf8'));
    if (Number.isInteger(pid) && processIsRunning(pid)) {
      throw new Error(`Canvas/LTI launcher is already running as process ${pid}`);
    }
    fs.unlinkSync(lockFile);
  }
  fs.writeFileSync(lockFile, String(process.pid));
}

function portIsOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.setTimeout(500, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function waitForPort(port, label, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await portIsOpen(port)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${label} did not begin listening on port ${port}`);
}

function startBrewService(name) {
  const result = spawnSync('brew', ['services', 'start', name], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `Unable to start Homebrew service ${name}`);
  }
  process.stdout.write(`[services] ${name} ready\n`);
}

function startChild(label, command, args, options = {}) {
  process.stdout.write(`[${label}] starting\n`);
  const child = spawn(command, args, {
    cwd: options.cwd ?? root,
    env: options.env ?? process.env,
    stdio: 'inherit',
  });
  children.push({ label, child });
  child.once('exit', (code, signal) => {
    if (shuttingDown) return;
    const reason = signal ? `signal ${signal}` : `exit code ${code}`;
    process.stderr.write(`[${label}] stopped unexpectedly (${reason})\n`);
    void shutdown(code || 1);
  });
  return child;
}

let shuttingDown = false;
async function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const { child } of children) {
    if (!child.killed) child.kill('SIGINT');
  }
  try {
    fs.unlinkSync(lockFile);
  } catch {
    // The lock may already have been removed after an interrupted startup.
  }
  setTimeout(() => process.exit(exitCode), 250).unref();
}

async function main() {
  requirePath(canvasRoot, 'Canvas checkout');
  requirePath(certificate, 'Local HTTPS certificate');
  requirePath(certificateKey, 'Local HTTPS certificate key');
  requirePath(rubyBin, 'Homebrew Ruby 3.4');
  acquireLock();

  startBrewService('postgresql@14');
  startBrewService('redis');

  if (await portIsOpen(3000)) {
    process.stdout.write('[canvas] port 3000 already open; using the existing server\n');
  } else {
    const binding = `ssl://127.0.0.1:3000?key=${certificateKey}&cert=${certificate}`;
    startChild('canvas', 'bundle', ['exec', 'rails', 'server', '-b', binding], {
      cwd: canvasRoot,
      env: {
        ...process.env,
        PATH: `${rubyBin}:${process.env.PATH ?? ''}`,
      },
    });
  }

  if (await portIsOpen(3005)) {
    process.stdout.write('[lti] port 3005 already open; using the existing gateway\n');
  } else {
    startChild('lti', 'pnpm', ['dev:web:lti']);
  }
  startChild('convex', 'pnpm', ['convex:dev']);

  await Promise.all([
    waitForPort(3000, 'Canvas'),
    waitForPort(3005, 'LTI gateway'),
  ]);
  const theme = spawnSync('node', [path.join(root, 'scripts/apply-local-canvas-theme.mjs')], {
    cwd: root,
    encoding: 'utf8',
  });
  if (theme.error) throw theme.error;
  if (theme.status !== 0) {
    throw new Error(theme.stderr.trim() || 'Could not apply local Canvas theme');
  }
  process.stdout.write(theme.stdout);
  process.stdout.write('\nCanvas:      https://localhost:3000\n');
  process.stdout.write('LTI gateway: https://localhost:3005\n');
  process.stdout.write('Press Ctrl-C to stop Canvas, Convex, and the LTI gateway.\n');
}

process.on('SIGINT', () => void shutdown(0));
process.on('SIGTERM', () => void shutdown(0));

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  void shutdown(1);
});
