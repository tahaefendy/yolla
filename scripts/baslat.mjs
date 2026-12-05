// Yerel test için API ve web sitesini tek pencerede başlatır. Ctrl+C ikisini de kapatır.
// Kullanım: `npm run baslat` veya kökteki baslat.bat
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const windows = process.platform === 'win32';
const apiPort = Number(process.env.PORT || 4000);
const webPort = Number(process.env.WEB_PORT || 3000);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const webUrl = `http://127.0.0.1:${webPort}`;

function fail(message) {
  console.error(`\n[baslat] ${message}`);
  process.exit(1);
}

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 24 || (major === 24 && minor < 7)) fail(`Node.js 24.7 veya üstü gerekir (kurulu: ${process.versions.node}).`);

const next = join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
if (!existsSync(next)) {
  console.log('[baslat] Bağımlılıklar kuruluyor (ilk çalıştırma)...');
  const install = spawnSync('npm', ['install'], { cwd: root, stdio: 'inherit', shell: windows });
  if (install.status !== 0) fail('npm install başarısız oldu.');
}

if (!existsSync(join(root, '.env'))) {
  copyFileSync(join(root, '.env.example'), join(root, '.env'));
  console.log('[baslat] .env yoktu, .env.example kopyalandı.');
}

const free = (port) =>
  new Promise((resolve) => {
    const probe = createServer()
      .once('error', () => resolve(false))
      .once('listening', () => probe.close(() => resolve(true)))
      .listen(port, '127.0.0.1');
  });
for (const port of [apiPort, webPort]) {
  if (!(await free(port))) fail(`${port} portu dolu. Açık kalan eski API/web pencerelerini kapatıp (Ctrl+C) yeniden deneyin.`);
}

const children = [];
let closing = false;

function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  // Windows'ta alt süreçlerin de kapanması için ağaç olarak sonlandırılır.
  if (windows) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGTERM');
}

function start(name, args, cwd, env) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on('line', (line) => console.log(`[${name}] ${line}`));
  }
  child.on('exit', (code) => {
    if (closing) return;
    // Biri kapanırsa diğeri yarım çalışmasın.
    closing = true;
    console.error(`\n[baslat] ${name} kapandı (kod ${code}). Diğeri de kapatılıyor; hata yukarıda yazıyor.`);
    process.exitCode = 1;
    children.forEach(stop);
  });
  children.push(child);
}

start('api', [join('apps', 'api', 'src', 'main.ts')], root, { ...process.env, PORT: String(apiPort) });
start('web', [next, 'dev', '-H', '127.0.0.1', '-p', String(webPort)], join(root, 'apps', 'web'), {
  ...process.env,
  PORT: String(webPort),
  API_URL: apiUrl,
});

// Ctrl+C aynı penceredeki alt süreçlere de ulaşır; API verisini kaydedip kapanır.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    closing = true;
    console.log('\n[baslat] Kapatılıyor...');
    setTimeout(() => children.forEach(stop), 4000).unref();
  });
}

async function ready(url) {
  for (let i = 0; i < 120 && !closing; i++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(60_000) })).ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

if ((await ready(`${apiUrl}/api/health`)) && (await ready(webUrl))) {
  console.log(`\n[baslat] Hazır → ${webUrl}  (yönetim: ${webUrl}/yonetim)\n[baslat] Kapatmak için Ctrl+C.\n`);
  if (process.env.TARAYICI !== '0' && windows) spawn('cmd', ['/c', 'start', '', webUrl], { stdio: 'ignore' });
} else if (!closing) {
  console.error('[baslat] Sunucular süresinde yanıt vermedi; yukarıdaki çıktıya bakın.');
}
