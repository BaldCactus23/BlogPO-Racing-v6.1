import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIST = join(ROOT, 'dist');
const OUT = join(ROOT, 'acceptance');
if (!existsSync(join(DIST, 'index.html'))) throw new Error('Run npm run build first');
await mkdir(OUT, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.glb': 'model/gltf-binary' };
const server = createServer(async (req, res) => {
  try {
    const raw = req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0];
    const file = resolve(DIST, '.' + decodeURIComponent(raw));
    if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return; }
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream' });
    res.end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
page.setDefaultTimeout(45000);
const errors = [];
page.on('pageerror', error => errors.push(String(error)));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
const debug = () => page.evaluate(() => window.__raceDebug());
const advance = (frames, target, render = false) => page.evaluate(({ frames, target, render }) => window.__raceAdvance(frames, target, render), { frames, target, render });
const clamp = value => Math.max(-4.2, Math.min(4.2, value));
function targetFor(state) {
  const player = state.racers.find(car => car.id === 'rose');
  const gift = state.gifts.filter(item => !item.claimedBy && item.s > player.s + 2 && item.s < player.s + 82).sort((a, b) => a.s - b.s)[0];
  return gift ? (gift.x >= 0 ? -3.5 : 3.5) : 0;
}
async function shot(name) {
  const state = await advance(0, undefined, true);
  await page.screenshot({ path: join(OUT, name), timeout: 45000 });
  return { file: name, time: state.time, playerS: state.playerS, lap: state.lap };
}
async function gestures() {
  const cdp = await page.context().newCDPSession(page);
  let point = null;
  return {
    async target(value, state) {
      const desired = clamp(value), delta = desired - state.playerTargetX;
      if (Math.abs(delta) < .015) return;
      let dx = delta / 2.35 * 360 * .2;
      if (Math.abs(dx) < 3) return;
      if (!point || point.x + dx < 18 || point.x + dx > 342) {
        if (point) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        point = { x: 180, y: 576 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 0 }] });
      }
      point.x += dx;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y, id: 0 }] });
    },
    async end() { if (point) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); },
  };
}
async function drive(frames, control) {
  for (let left = frames; left > 0;) {
    const state = await debug();
    if (state.phase !== 'running') break;
    await control.target(targetFor(state), state);
    const chunk = Math.min(30, left);
    await advance(chunk, undefined, false);
    left -= chunk;
  }
}
const records = [], candidates = [], seen = new Set();
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/?seed=1000`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__GAME_READY__ === true);
  await page.getByRole('button', { name: /Играть/ }).click();
  await page.waitForFunction(() => window.__raceDebug()?.phase === 'running');
  await advance(0, undefined, false);
  const initial = await debug();
  if (initial.countdown > 0) await advance(Math.ceil(initial.countdown * 60), undefined, false);
  const control = await gestures();
  for (let tick = 0; tick < 220 && records.length < 2; tick++) {
    const state = await debug();
    if (state.phase !== 'running') break;
    for (const item of state.magnets.filter(item => item.owner !== 'rose' && item.target !== 'rose')) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      const owner = state.racers.find(car => car.id === item.owner);
      const traffic = state.traffic.find(car => car.id === item.trafficId);
      candidates.push({ id: item.id, lap: owner?.s >= 900 ? 2 : 1, phase: item.phase, owner: item.owner, target: item.target, trafficId: item.trafficId, distance: traffic ? traffic.s - state.playerS : null });
    }
    const action = state.magnets.find(item => item.phase !== 'done' && item.owner !== 'rose' && item.target !== 'rose');
    if (action) {
      const owner = state.racers.find(car => car.id === action.owner);
      const traffic = state.traffic.find(car => car.id === action.trafficId);
      const lap = owner.s >= 900 ? 2 : 1;
      if (!records.some(record => record.lap === lap) && traffic) {
        const before = { action: { ...action }, traffic: { ...traffic }, frame: await shot(`magnet-bot-lap-${lap}-warning.png`) };
        await drive(60, control);
        const middleState = await debug();
        const middle = { action: { ...middleState.magnets.find(item => item.id === action.id) }, traffic: { ...middleState.traffic.find(car => car.id === action.trafficId) }, frame: await shot(`magnet-bot-lap-${lap}-moving.png`) };
        await drive(60, control);
        const afterState = await debug();
        const after = { action: { ...afterState.magnets.find(item => item.id === action.id) }, traffic: { ...afterState.traffic.find(car => car.id === action.trafficId) }, frame: await shot(`magnet-bot-lap-${lap}-done.png`) };
        const deltaX = after.traffic.x - action.startX;
        if (Math.abs(deltaX) < .3) throw new Error(`Magnet ${action.id} did not move its traffic car`);
        records.push({ lap, magnetId: action.id, owner: action.owner, target: action.target, trafficId: action.trafficId, model: traffic.model, before, middle, after, deltaX });
      }
    }
    await drive(30, control);
  }
  await control.end();
  if (records.length !== 2) throw new Error(`Expected bot magnets on both laps, got ${records.length}`);
  if (errors.length) throw new Error(errors.join('; '));
  await writeFile(join(OUT, 'magnet-bot-evidence.json'), JSON.stringify({ seed: 1000, viewport: { width: 360, height: 800 }, records, candidates, errors }, null, 2));
  console.log('MAGNET EVIDENCE OK', records.map(record => ({ lap: record.lap, model: record.model, deltaX: record.deltaX })));
} catch (error) {
  const last = await debug().catch(() => null);
  await writeFile(join(OUT, 'magnet-evidence-failure.json'), JSON.stringify({ error: String(error), errors, records, candidates, last: last ? { time: last.time, phase: last.phase, playerS: last.playerS, magnets: last.magnets } : null }, null, 2));
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
