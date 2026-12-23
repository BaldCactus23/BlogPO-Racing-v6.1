import { getRaceControls, startRace } from './startRace';
import type { RaceOptions, RacePhase } from './types';

interface Session { canvas: HTMLCanvasElement; dispose: () => void }
let session: Session | null = null;

export interface ShellHooks extends RaceOptions {}

export function startGame(canvas: HTMLCanvasElement, hooks: ShellHooks = {}): void {
  stopGame();
  const dispose = startRace(canvas, { opponentCount: 4, trafficCount: 8, ...hooks });
  session = { canvas, dispose };
}

export function commandGame(action: 'play' | 'pause' | 'repeat' | 'newRace' | 'exit' | 'sound'): void {
  if (!session) return;
  const controls = getRaceControls(session.canvas);
  if (!controls) return;
  if (action === 'sound') controls.toggleSound();
  else controls[action]();
}

export function stopGame(): void {
  session?.dispose();
  session = null;
}
