export type RacerId = 'rose' | 'gold' | 'mint' | 'lilac' | 'sky';
export type Prize = 'magnet' | 'turbo' | 'shield';
export type Personality = 'player' | 'inside' | 'attacker' | 'careful' | 'risk';
export type RacePhase = 'title' | 'running' | 'paused' | 'finished';
export type RenderQuality = 1 | 0.6666666666666666 | 0.5;
export type TrafficModel = 'compact' | 'taxi' | 'wagon' | 'minibus' | 'delivery' | 'icecream';

export interface RaceTelemetry {
  speedKmh: number;
  distance: number;
  lap: number;
  place: number;
  progress: number;
  countdown: number;
  turbo: number;
  shield: number;
  magnet: number;
  fps: number;
}

export interface RaceOptions {
  opponentCount?: 0 | 1 | 2 | 3 | 4;
  trafficCount?: number;
  seed?: number;
  getBeat?: () => number;
  onFinish?: (result: FinishResult) => void;
  onExit?: () => void;
  onPhase?: (phase: RacePhase) => void;
  onReady?: () => void;
  onSound?: (enabled: boolean) => void;
  onError?: (message: string) => void;
  onTelemetry?: (telemetry: RaceTelemetry) => void;
  signal?: AbortSignal;
  slipstream?: boolean;
  quality?: RenderQuality;
  gifts?: boolean;
  countdown?: boolean;
}

export interface RaceControls {
  play: () => void;
  pause: () => void;
  repeat: () => void;
  newRace: () => void;
  exit: () => void;
  toggleSound: () => void;
}

export interface Racer {
  id: RacerId;
  personality: Personality;
  s: number;
  previousS: number;
  x: number;
  previousX: number;
  vx: number;
  targetX: number;
  speed: number;
  width: number;
  length: number;
  wheelRadius: number;
  wheelSpin: number;
  wheelTurn: number;
  yawOffset: number;
  roll: number;
  pitch: number;
  accel: number;
  goal: number;
  brakeLights: boolean;
  finished: boolean;
  finishTime: number | null;
  finishPlace: number | null;
  pickups: number;
  turbo: number;
  shield: number;
  shieldUsed: boolean;
  boost: number;
  magnetPending: number;
  contactCooldowns: Record<string, number>;
  aiPhase: number;
}

export interface Gift {
  id: string;
  s: number;
  x: number;
  width: number;
  length: number;
  prize: Prize;
  claimedBy: RacerId | null;
  claimTime: number | null;
  missedByPlayer: boolean;
}

export interface TrafficCar {
  id: string;
  model: TrafficModel;
  color: number;
  s: number;
  previousS: number;
  x: number;
  previousX: number;
  vx: number;
  targetX: number;
  speed: number;
  targetSpeed: number;
  cruiseSpeed: number;
  pendingX: number | null;
  width: number;
  length: number;
  wheelRadius: number;
  wheelSpin: number;
  indicator: number;
  warning: number;
  maneuverId: string | null;
  contactCooldowns: Record<string, number>;
  aiPhase: number;
}

export interface MagnetAction {
  id: string;
  owner: RacerId;
  target: RacerId;
  trafficId: string;
  phase: 'warning' | 'moving' | 'done';
  timer: number;
  fixedX: number;
  startX: number;
  eventLogged: boolean;
}

export interface RaceEvent {
  time: number;
  type: 'pickup' | 'miss' | 'magnet' | 'turbo' | 'shield' | 'contact' | 'finish' | 'fallback' | 'lap';
  racer: RacerId;
  lap: number;
  s: number;
  kmh: number;
  giftId?: string;
  giftX?: number;
  prize?: Prize;
  target?: RacerId;
  trafficId?: string;
  outcome: string;
  place?: number;
  gap?: number;
}

export interface FinishResult {
  seed: number;
  place: number;
  time: number;
  gap: number;
  events: RaceEvent[];
}

export interface RaceState {
  seed: number;
  time: number;
  countdown: number;
  phase: RacePhase;
  racers: Racer[];
  gifts: Gift[];
  traffic: TrafficCar[];
  magnets: MagnetAction[];
  events: RaceEvent[];
  finishResult: FinishResult | null;
  finishShownAt: number;
}
