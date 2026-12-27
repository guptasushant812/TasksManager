import net from 'node:net';
import { spawn } from 'node:child_process';

const HOST = '127.0.0.1';
const PORT = 4000;
const TIMEOUT_MS = 60_000;
const POLL_MS = 300;

let child = null;
let stopped = false;

function checkPort() {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: HOST, port: PORT });
    const done = (ok) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(500);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

async function waitForBackend() {
  const start = Date.now();
  let logged = false;

  while (!stopped) {
    if (await checkPort()) return;
    if (!logged) {
      console.log('Waiting for backend on http://127.0.0.1:4000 before starting Next.js...');
      logged = true;
    }
    if (Date.now() - start >= TIMEOUT_MS) {
      console.warn('Backend did not open port 4000 within 60s; starting Next.js anyway.');
      return;
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

function shutdown(signal) {
  stopped = true;
  if (child && !child.killed) {
    child.kill(signal);
  }
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

await waitForBackend();

if (!stopped) {
  child = spawn('npm', ['run', 'dev', '--prefix', 'client'], {
    stdio: 'inherit',
    shell: true,
  });
  child.on('exit', (code) => process.exit(code ?? 0));
}
