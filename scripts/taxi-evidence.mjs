import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIST = join(ROOT, 'dist'), OUT = join(ROOT, 'acceptance');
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
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
page.setDefaultTimeout(45000);
const errors = [];
page.on('pageerror', error => errors.push(String(error)));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
const debug = () => page.evaluate(() => window.__raceDebug());
const advance = (frames, target, render = false) => page.evaluate(({ frames, target, render }) => window.__raceAdvance(frames, target, render), { frames, target, render });
const cdp = await page.context().newCDPSession(page);
let point = null;
async function steer(target, state) {
  const delta = Math.max(-4.2, Math.min(4.2, target)) - state.playerTargetX;
  if (Math.abs(delta) < .015) return;
  let dx = delta / 2.35 * 390 * .2;
  if (Math.abs(dx) < 3) return;
  if (!point || point.x + dx < 18 || point.x + dx > 372) {
    if (point) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    point = { x: 195, y: 610 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y, id: 0 }] });
  }
  point.x += dx;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y, id: 0 }] });
}
async function shot(name) {
  const state = await advance(0, undefined, true);
  await page.screenshot({ path: join(OUT, name), timeout: 45000 });
  return { file: name, time: state.time, playerS: state.playerS, playerX: state.playerX, speedKmh: state.speedKmh };
}
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/?seed=1000`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__GAME_READY__ === true);
  await page.getByRole('button', { name: /Играть/ }).click();
  await page.waitForFunction(() => window.__raceDebug()?.phase === 'running');
  const initial = await debug();
  await advance(Math.ceil(initial.countdown * 60), undefined, false);
  let contact = null, overtake = null, contactState = null, overtakeState = null;
  for (let tick = 0; tick < 160 && !overtake; tick++) {
    const state = await debug();
    if (state.phase !== 'running') break;
    const taxi = state.traffic.find(car => car.id === 'traffic-2');
    if (!taxi || taxi.model !== 'taxi') throw new Error('traffic-2 is not the ordinary taxi');
    const player = state.racers.find(car => car.id === 'rose');
    const target = contact ? (taxi.x >= 0 ? -3.7 : 3.7) : taxi.x;
    await steer(target, state);
    await advance(15, undefined, false);
    const next = await debug();
    const hits = next.events.filter(event => event.racer === 'rose' && event.type === 'contact' && event.trafficId === 'traffic-2');
    if (!contact && hits.length) {
      if (next.events.some(event => event.racer === 'rose' && ['magnet', 'fallback'].includes(event.type) && event.time <= hits[0].time)) throw new Error('Taxi contact was not magnet-free');
      contact = hits[0]; contactState = await shot('taxi-solid-contact.png');
      if (next.playerS > next.traffic.find(car => car.id === 'traffic-2').s) throw new Error('Player passed through the taxi body');
    }
    if (contact && next.playerS > taxi.s + 6 && Math.abs(next.playerX - taxi.x) > 2) {
      const laterHits = next.events.filter(event => event.racer === 'rose' && event.type === 'contact' && event.trafficId === 'traffic-2');
      if (laterHits.length !== 1) throw new Error('Clean overtake produced another taxi contact');
      overtake = { taxiId: 'traffic-2', taxiS: taxi.s, taxiX: taxi.x, playerS: next.playerS, playerX: next.playerX, speedKmh: next.speedKmh, eventCount: laterHits.length };
      overtakeState = await shot('taxi-clean-overtake.png');
    }
  }
  if (point) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  if (!contact || !overtake) throw new Error(`Incomplete taxi evidence: contact=${Boolean(contact)}, overtake=${Boolean(overtake)}`);
  if (errors.length) throw new Error(errors.join('; '));
  await writeFile(join(OUT, 'taxi-contact-evidence.json'), JSON.stringify({ seed: 1000, viewport: { width: 390, height: 844 }, contact, contactState, overtake, overtakeState, errors }, null, 2));
  console.log('TAXI EVIDENCE OK', { contactTime: contact.time, overtake });
} catch (error) {
  if (point) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).catch(() => {});
  await writeFile(join(OUT, 'taxi-evidence-failure.json'), JSON.stringify({ error: String(error), errors, last: await debug().catch(() => null) }, null, 2));
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
