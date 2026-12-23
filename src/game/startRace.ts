import { RaceAudio } from './audio';
import { GameLoop } from './engine';
import { Input } from './input';
import { RaceRenderer } from './renderer';
import { RaceSimulation } from './simulation';
import { RACE_CONFIG } from './config';
import type { RaceControls, RaceOptions, RacePhase } from './types';

declare global {
  interface Window {
    __gameProbe?: () => { x: number; y: number; z: number };
    __GAME_READY__?: boolean;
    __raceDebug?: () => any;
    __raceAdvance?: (frames: number, targetX?: number, render?: boolean) => any;
  }
}

const registry = new WeakMap<HTMLCanvasElement, RaceControls>();
const freshSeed = () => {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return value[0] || 1;
};

export function getRaceControls(canvas: HTMLCanvasElement): RaceControls | null {
  return registry.get(canvas) ?? null;
}

/** Mount an independent race. The returned function releases every owned resource. */
export function startRace(root: HTMLElement | HTMLCanvasElement, options: RaceOptions = {}): () => void {
  const ownsCanvas = !(root instanceof HTMLCanvasElement);
  const canvas = ownsCanvas ? document.createElement('canvas') : root;
  if (ownsCanvas) { canvas.id = 'game-canvas'; root.appendChild(canvas); }
  let seed = options.seed ?? freshSeed();
  let simulation = new RaceSimulation(seed, options);
  let renderer: RaceRenderer | null = null;
  let disposed = false, ready = false, finishedSent = false, heardEvents = 0;
  let manualDrive = false;
  let lastTelemetry = 0;
  const input = new Input(canvas);
  const audio = new RaceAudio();
  const quality = options.quality ?? 1;
  const phase = (value: RacePhase) => options.onPhase?.(value);
  const consumeAudioEvents = () => {
    const fresh = simulation.state.events.slice(heardEvents);
    heardEvents = simulation.state.events.length;
    for (const event of fresh) {
      if (event.racer === 'rose' && (event.type === 'pickup' || event.type === 'turbo' || event.type === 'contact')) audio.effect(event.type);
      if (event.racer === 'rose' && event.type === 'shield' && event.outcome.includes('absorbed')) audio.effect('shield');
      if (event.type === 'magnet' && event.outcome.startsWith('warning')) audio.effect('magnet');
    }
  };

  const reset = (nextSeed: number, start: boolean) => {
    seed = nextSeed >>> 0;
    simulation = new RaceSimulation(seed, options);
    input.syncTarget(simulation.player.targetX); input.clearActions();
    finishedSent = false; heardEvents = 0;
    if (start) simulation.start();
    phase(simulation.state.phase);
  };
  const play = () => {
    if (!ready || disposed) return;
    simulation.start(); input.clearActions(); phase(simulation.state.phase);
  };
  const pause = () => {
    if (!ready || disposed) return;
    if (simulation.state.phase === 'running') simulation.pause();
    else if (simulation.state.phase === 'paused') simulation.start();
    input.clearActions(); phase(simulation.state.phase);
  };
  const controls: RaceControls = {
    play, pause,
    repeat: () => { if (ready && !disposed) reset(seed, true); },
    newRace: () => { if (ready && !disposed) reset(options.seed === undefined ? freshSeed() : seed + 1, simulation.state.phase === 'finished'); },
    exit: () => { if (!ready || disposed) return; reset(seed, false); options.onExit?.(); },
    toggleSound: () => { void audio.toggle().then(enabled => options.onSound?.(enabled)); },
  };
  registry.set(canvas, controls);

  const loop = new GameLoop({
    update: dt => {
      if (!ready || disposed) return;
      if (input.consumeAction('Space')) {
        if (simulation.state.phase === 'title') play();
        else if (simulation.state.phase === 'finished') controls.repeat();
        else pause();
      }
      if (input.consumeAction('Escape')) pause();
      // Verification advances the same simulation explicitly, without wall-clock catch-up.
      if (manualDrive) return;
      if (simulation.state.phase === 'running') {
        input.update(dt);
        simulation.step(dt, input.targetX);
        consumeAudioEvents();
        if (simulation.state.finishResult && !finishedSent) {
          finishedSent = true; phase('finished'); options.onFinish?.(simulation.state.finishResult);
        }
      }
      audio.update(simulation.player.speed, simulation.state.phase === 'running');
    },
    render: alpha => {
      if (!renderer || disposed) return;
      renderer.render(simulation.state, alpha);
      if (!ready) { ready = true; window.__GAME_READY__ = true; options.onReady?.(); }
      const now = performance.now();
      if (options.onTelemetry && now - lastTelemetry > 100) {
        lastTelemetry = now;
        options.onTelemetry({
          speedKmh: simulation.player.speed * 3.6, distance: simulation.player.s,
          lap: simulation.diagnostics().lap, place: simulation.place(),
          progress: Math.max(0, Math.min(1, simulation.player.s / RACE_CONFIG.FINISH)),
          countdown: simulation.state.countdown, turbo: simulation.player.turbo,
          shield: simulation.player.shield, magnet: simulation.player.magnetPending,
          fps: renderer.performance().fps,
        });
      }
    },
  });

  const resize = () => renderer?.resize();
  const visibility = () => {
    if (document.hidden && simulation.state.phase === 'running') { simulation.pause(); phase('paused'); }
  };
  const externalAbort = () => dispose();
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', visibility);
  options.signal?.addEventListener('abort', externalAbort, { once: true });

  const debug = () => ({
    ...simulation.diagnostics(), quality,
    audio: audio.enabled,
    audioEvents: [...audio.eventLog],
    performance: renderer?.performance() ?? null,
    inventory: renderer?.inventory() ?? [],
    models: { player: 'rose.glb', racers: simulation.state.racers.map(car => `${car.id}.glb`), traffic: [...new Set(simulation.state.traffic.map(car => `${car.model === 'icecream' ? 'icecream' : car.model}.glb`))] },
  });
  window.__gameProbe = () => ({ x: simulation.player.x, y: simulation.player.s, z: -simulation.player.s });
  window.__raceDebug = debug;
  window.__raceAdvance = (frames, targetX, render = true) => {
    if (!ready || disposed) throw new Error('Race is not ready');
    manualDrive = true;
    if (simulation.state.phase === 'title') simulation.start();
    if (targetX !== undefined) { input.syncTarget(targetX); simulation.player.targetX = input.targetX; }
    for (let i = 0; i < Math.max(0, Math.min(12000, Math.floor(frames))); i++) {
      if (simulation.state.phase !== 'running') break;
      simulation.step(RACE_CONFIG.FIXED_STEP, input.targetX);
    }
    consumeAudioEvents();
    if (render) renderer?.render(simulation.state, 1);
    if (simulation.state.finishResult && !finishedSent) {
      finishedSent = true; phase('finished'); options.onFinish?.(simulation.state.finishResult);
    }
    return debug();
  };

  void RaceRenderer.create(canvas, quality).then(value => {
    if (disposed) { value.dispose(); return; }
    renderer = value; loop.start();
  }).catch((error: unknown) => {
    if (disposed) return;
    options.onError?.(error instanceof Error ? error.message : String(error));
  });

  function dispose(): void {
    if (disposed) return;
    disposed = true; ready = false; loop.stop();
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', visibility);
    options.signal?.removeEventListener('abort', externalAbort);
    input.dispose(); audio.dispose(); renderer?.dispose(); registry.delete(canvas);
    if (ownsCanvas) canvas.remove();
    if (window.__gameProbe) delete window.__gameProbe;
    if (window.__raceDebug) delete window.__raceDebug;
    if (window.__raceAdvance) delete window.__raceAdvance;
    window.__GAME_READY__ = false;
  }

  if (options.signal?.aborted) dispose();
  phase('title');
  return dispose;
}
