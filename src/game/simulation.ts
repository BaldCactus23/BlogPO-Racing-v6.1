import { claim, crossings, FINISH, LAP, lapAt, road, signedGap, steer, wrap } from './circuit';
import { drive } from './drive';
import { RACE_CONFIG as C } from './config';
import { Random, streamSeed } from './prng';
import type {
  FinishResult, Gift, MagnetAction, Personality, Prize, RaceEvent, RaceOptions,
  RaceState, Racer, RacerId, TrafficCar, TrafficModel,
} from './types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isTraffic = (car: Racer | TrafficCar): car is TrafficCar => 'model' in car;
const SIZE: Record<TrafficModel, [number, number, number]> = {
  compact: [1.76, 3.75, .31], taxi: [1.84, 4.35, .33], wagon: [1.88, 4.55, .34],
  minibus: [1.96, 4.75, .36], delivery: [1.98, 4.65, .36], icecream: [2.04, 4.2, .37],
};
const GRID: Array<{ id: RacerId; personality: Personality; s: number; x: number }> = [
  { id: 'gold', personality: 'inside', s: 12, x: -1.8 },
  { id: 'mint', personality: 'attacker', s: 6, x: 1.8 },
  { id: 'rose', personality: 'player', s: 0, x: 0 },
  { id: 'lilac', personality: 'careful', s: -6, x: -1.8 },
  { id: 'sky', personality: 'risk', s: -12, x: 1.8 },
];
const MODELS: TrafficModel[] = ['compact', 'taxi', 'wagon', 'minibus', 'delivery', 'icecream', 'compact', 'wagon'];
const COLORS = [0x69b8dc, 0xffcf3c, 0xe98f72, 0x8fbf91, 0xe8e0cb, 0xfff1d2, 0xb59adb, 0x79bdb4];

export class RaceSimulation {
  state: RaceState;
  readonly initialSeed: number;
  private readonly options: RaceOptions;
  private readonly layoutRandom: Random;
  private readonly prizeRandom: Random;
  private readonly aiRandom: Random;
  private readonly trafficRandom: Random;
  private readonly claimed = new Set<string>();
  private magnetSerial = 0;

  constructor(seed: number, options: RaceOptions = {}) {
    this.initialSeed = seed >>> 0;
    this.options = options;
    this.layoutRandom = new Random(streamSeed(seed, 'layout'));
    this.prizeRandom = new Random(streamSeed(seed, 'prizes'));
    this.aiRandom = new Random(streamSeed(seed, 'drivers'));
    this.trafficRandom = new Random(streamSeed(seed, 'traffic'));
    const opponents = options.opponentCount ?? 4;
    const activeOpponents = new Set<RacerId>(['gold', 'mint', 'lilac', 'sky'].slice(0, opponents) as RacerId[]);
    const racers = GRID.filter(car => car.id === 'rose' || activeOpponents.has(car.id))
      .map(car => this.makeRacer(car.id, car.personality, car.s, car.x));
    const trafficCount = Math.max(0, Math.min(8, options.trafficCount ?? 8));
    this.state = {
      seed: this.initialSeed,
      time: 0,
      countdown: options.countdown === false ? 0 : C.COUNTDOWN,
      phase: 'title', racers,
      gifts: options.gifts === false ? [] : this.makeGifts(),
      traffic: this.makeTraffic(trafficCount), magnets: [], events: [],
      finishResult: null, finishShownAt: 0,
    };
  }

  private makeRacer(id: RacerId, personality: Personality, s: number, x: number): Racer {
    return {
      id, personality, s, previousS: s, x, previousX: x, vx: 0, targetX: x,
      speed: 0, width: 1.9, length: 4, wheelRadius: .34, wheelSpin: 0,
      wheelTurn: 0, yawOffset: 0, roll: 0, pitch: 0, accel: 0, goal: 0, brakeLights: false,
      finished: false, finishTime: null, finishPlace: null, pickups: 0,
      turbo: 0, shield: 0, shieldUsed: false, boost: 0, magnetPending: 0,
      contactCooldowns: {}, aiPhase: this.aiRandom.range(0, 20),
    };
  }

  private makeGifts(): Gift[] {
    const prizes: Prize[] = ['turbo', 'shield', 'magnet'];
    const gifts: Gift[] = [];
    for (let lap = 0; lap < 2; lap++) {
      let previousSide = -1;
      C.STATIONS.forEach((station, index) => {
        let side = this.layoutRandom.int(0, 2);
        if (index > 0 && side === previousSide && this.layoutRandom.next() < .72) side = (side + 1 + this.layoutRandom.int(0, 1)) % 3;
        previousSide = side;
        const base = [-2.65, 0, 2.65][side];
        gifts.push({
          id: `gift-${lap + 1}-${index + 1}`, s: station + lap * LAP,
          x: clamp(base + this.layoutRandom.range(-.35, .35), -3.05, 3.05),
          width: 1.1, length: 1.1, prize: this.prizeRandom.pick(prizes),
          claimedBy: null, claimTime: null, missedByPlayer: false,
        });
      });
    }
    return gifts;
  }

  private makeTraffic(count: number): TrafficCar[] {
    const stations = [38, 94, 176, 272, 382, 505, 635, 780];
    return stations.slice(0, count).map((s, index) => {
      const model = MODELS[index];
      const [width, length, wheelRadius] = SIZE[model];
      const speed = this.trafficRandom.range(12, 19);
      const x = [-2.65, 0, 2.65][index % 3] + this.trafficRandom.range(-.2, .2);
      return {
        id: `traffic-${index + 1}`, model, color: COLORS[index], s, previousS: s,
        x, previousX: x, vx: 0, targetX: x, speed, targetSpeed: speed, cruiseSpeed: speed, pendingX: null,
        width, length, wheelRadius, wheelSpin: 0, indicator: 0, warning: 0,
        maneuverId: null, contactCooldowns: {}, aiPhase: this.trafficRandom.range(0, 18),
      };
    });
  }

  get player(): Racer { return this.state.racers.find(car => car.id === 'rose')!; }
  start(): void {
    if (this.state.phase === 'finished') return;
    this.state.phase = 'running';
  }
  pause(): void { if (this.state.phase === 'running') this.state.phase = 'paused'; }

  place(): number {
    const order = [...this.state.racers].sort((a, b) => {
      if (a.finishTime !== null && b.finishTime !== null) return a.finishTime - b.finishTime || a.id.localeCompare(b.id);
      if (a.finishTime !== null) return -1;
      if (b.finishTime !== null) return 1;
      return b.s - a.s || a.id.localeCompare(b.id);
    });
    return order.findIndex(car => car.id === 'rose') + 1;
  }

  visibleGift(): Gift | null {
    const p = this.player;
    let result: Gift | null = null;
    for (const gift of this.state.gifts) {
      if (gift.claimedBy || gift.s < p.s - 5 || gift.s > p.s + C.GIFT_LOOKAHEAD) continue;
      if (!result || gift.s < result.s) result = gift;
    }
    return result;
  }

  private event(racer: Racer, type: RaceEvent['type'], outcome: string, extra: Partial<RaceEvent> = {}): void {
    this.state.events.push({
      time: this.state.time, type, racer: racer.id, lap: lapAt(racer.s), s: racer.s,
      kmh: racer.speed * 3.6, outcome, ...extra,
    });
  }

  step(dt: number, playerTarget = this.player.targetX): void {
    if (this.state.phase !== 'running') return;
    if (Math.abs(dt - C.FIXED_STEP) > 1e-8) throw new Error('RaceSimulation requires a fixed 1/60 s step');
    if (this.state.countdown > 0) {
      this.state.countdown = Math.max(0, this.state.countdown - dt);
      return;
    }
    this.state.time += dt;
    this.player.targetX = clamp(playerTarget, C.PLAYER_MIN_X, C.PLAYER_MAX_X);
    for (const car of this.state.racers) {
      car.turbo = Math.max(0, car.turbo - dt);
      car.shield = Math.max(0, car.shield - dt);
      if (!car.shield) car.shieldUsed = false;
      car.boost = Math.max(0, car.boost - dt);
      for (const id of Object.keys(car.contactCooldowns)) car.contactCooldowns[id] = Math.max(0, car.contactCooldowns[id] - dt);
    }
    for (const car of this.state.traffic) {
      car.warning = Math.max(0, car.warning - dt);
      car.indicator = Math.max(0, car.indicator - dt);
      for (const id of Object.keys(car.contactCooldowns)) car.contactCooldowns[id] = Math.max(0, car.contactCooldowns[id] - dt);
    }

    this.updateMagnets(dt);
    this.updateTraffic(dt);
    const targets = new Map<RacerId, number>();
    for (const car of this.state.racers) targets.set(car.id, car.id === 'rose' ? this.player.targetX : this.botTarget(car));
    for (const car of this.state.racers) {
      car.previousS = car.s; car.previousX = car.x;
      const next = drive(car, {
        target: targets.get(car.id)!, turbo: car.turbo > 0,
        slip: car.boost > 0, limit: car.finished ? 18 : undefined,
      });
      car.s = next.s; car.x = next.x; car.vx = next.vx; car.speed = next.speed;
      car.goal = next.goal; car.accel = next.accel; car.wheelTurn = next.wheelTurn;
      car.yawOffset = next.yawOffset; car.roll = next.roll; car.pitch = next.pitch;
      car.brakeLights = next.brakeLights; car.wheelSpin += next.ds / car.wheelRadius;
    }
    this.resolveContacts();
    this.resolveGifts();
    this.resolveCrossings();
  }

  private botTarget(car: Racer): number {
    const curve = road(car.s + 24).curvature;
    let target = car.personality === 'inside' ? (curve > .002 ? -2.15 : curve < -.002 ? 2.15 : 0)
      : car.personality === 'careful' ? 1.15
      : car.personality === 'attacker' ? -1.1 : 0;
    target += Math.sin(this.state.time * .32 + car.aiPhase) * .24;
    const vehicles: Array<Racer | TrafficCar> = [...this.state.racers, ...this.state.traffic];
    const ahead = vehicles.filter(other => other !== car && other.s > car.s && other.s - car.s < (car.personality === 'attacker' ? 30 : 21))
      .sort((a, b) => a.s - b.s)[0];
    if (ahead && Math.abs(ahead.x - car.x) < 1.8) {
      const left = clamp(ahead.x - 2.25, C.PLAYER_MIN_X, C.PLAYER_MAX_X);
      const right = clamp(ahead.x + 2.25, C.PLAYER_MIN_X, C.PLAYER_MAX_X);
      target = Math.abs(left - car.x) < Math.abs(right - car.x) ? left : right;
      if (car.personality === 'careful') target = car.x;
    }
    const gift = this.state.gifts.filter(item => !item.claimedBy && item.s >= car.s && item.s < car.s + 105)
      .sort((a, b) => a.s - b.s)[0];
    if (gift) {
      const interest = car.personality === 'risk' ? .9 : car.personality === 'attacker' ? .52 : car.personality === 'inside' ? .24 : .16;
      const hash = [...car.id + gift.id].reduce((sum, letter) => (sum * 33 + letter.charCodeAt(0)) >>> 0, 5381) / 0xffffffff;
      const playerDistance = Math.abs(this.player.s - gift.s);
      const yields = car.personality === 'careful' && playerDistance < Math.abs(car.s - gift.s);
      if (hash < interest && !yields) target = gift.x;
    }
    car.targetX = clamp(target, C.PLAYER_MIN_X, C.PLAYER_MAX_X);
    return car.targetX;
  }

  private updateTraffic(dt: number): void {
    const vehicles: Array<Racer | TrafficCar> = [...this.state.racers, ...this.state.traffic];
    for (const car of this.state.traffic) {
      car.previousS = car.s; car.previousX = car.x;
      const action = this.state.magnets.find(item => item.trafficId === car.id && item.phase !== 'done');
      if (action) {
        car.pendingX = null;
        // The indicator and targetZone are visible for a full second before movement.
        if (action.phase === 'moving') car.targetX = action.fixedX;
        car.indicator = Math.max(car.indicator, .12);
      } else {
        if (car.warning <= 0 && car.pendingX !== null) {
          car.targetX = car.pendingX; car.pendingX = null;
        }
        if (car.pendingX === null && Math.abs(car.targetX - car.x) < .18) {
          const pursuer = this.state.racers.filter(racer => racer.s < car.s && car.s - racer.s < 12 && racer.speed > car.speed + 1 && Math.abs(racer.x - car.x) < 1.8)
            .sort((a, b) => b.s - a.s)[0];
          const before = Math.floor((this.state.time - dt + car.aiPhase) / 11);
          const after = Math.floor((this.state.time + car.aiPhase) / 11);
          if (pursuer || after !== before) {
            const direction = pursuer ? Math.sign(car.x - pursuer.x) || (this.trafficRandom.next() < .5 ? -1 : 1) : (this.trafficRandom.next() < .5 ? -1 : 1);
            const candidates = [clamp(car.x + direction * 2.5, -3.15, 3.15), clamp(car.x - direction * 2.5, -3.15, 3.15)];
            const lane = candidates.find(target => Math.abs(target - car.x) > .6 && this.safeLaneChange(car, target));
            if (lane !== undefined) { car.pendingX = lane; car.warning = 1; car.indicator = 1.9; }
          }
        }
      }
      const front = vehicles.filter(other => other !== car && other.s > car.s && other.s - car.s < 11 && Math.abs(other.x - car.x) < 1.65)
        .sort((a, b) => a.s - b.s)[0];
      car.targetSpeed = front ? Math.min(car.cruiseSpeed, Math.max(0, front.speed - .35)) : car.cruiseSpeed;
      const steering = steer(car, car.targetX, dt, car.width / 2);
      car.vx = clamp(steering.vx, -2.2, 2.2);
      car.x = clamp(car.x + car.vx * dt, -4.1, 4.1);
      const acceleration = clamp((car.targetSpeed - car.speed) * .7, -2.2, 1.1);
      car.speed = Math.max(0, car.speed + acceleration * dt);
      const k = road(car.s).curvature;
      const ds = Math.sqrt(Math.max(0, car.speed * car.speed - car.vx * car.vx)) * dt / (1 + car.x * k);
      car.s += ds;
      car.wheelSpin += ds / car.wheelRadius;
    }
  }

  private safeLaneChange(car: TrafficCar, target = car.targetX): boolean {
    const vehicles: Array<Racer | TrafficCar> = [...this.state.racers, ...this.state.traffic];
    return !vehicles.some(other => other !== car && Math.abs(other.s - car.s) < 10 && Math.abs(other.x - target) < 1.7);
  }

  private updateMagnets(dt: number): void {
    for (const car of this.state.racers) {
      if (car.magnetPending <= 0) continue;
      car.magnetPending = Math.max(0, car.magnetPending - dt);
      const action = this.tryMagnet(car);
      if (action) {
        car.magnetPending = 0;
        this.state.magnets.push(action);
      } else if (car.magnetPending <= 0) {
        car.boost = C.FALLBACK_DURATION;
        this.event(car, 'fallback', 'magnet became a short blue thrust', { prize: 'magnet' });
      }
    }
    for (const action of this.state.magnets) {
      if (action.phase === 'done') continue;
      action.timer -= dt;
      const traffic = this.state.traffic.find(car => car.id === action.trafficId);
      const owner = this.state.racers.find(car => car.id === action.owner);
      if (!traffic || !owner) { action.phase = 'done'; continue; }
      if (action.phase === 'warning' && action.timer <= 0) {
        action.phase = 'moving'; action.timer = C.MAGNET_MANEUVER; action.startX = traffic.x;
        this.event(owner, 'magnet', 'traffic begins a fixed-zone maneuver', {
          prize: 'magnet', target: action.target, trafficId: traffic.id,
        });
      } else if (action.phase === 'moving' && action.timer <= 0) {
        action.phase = 'done'; traffic.maneuverId = null; traffic.warning = 0;
        this.event(owner, 'magnet', 'traffic completed the maneuver', {
          prize: 'magnet', target: action.target, trafficId: traffic.id,
        });
      }
    }
    if (this.state.magnets.length > 12) this.state.magnets = this.state.magnets.filter(action => action.phase !== 'done');
  }

  private tryMagnet(owner: Racer): MagnetAction | null {
    if (this.state.magnets.some(action => action.owner === owner.id && action.phase !== 'done')) return null;
    const others = this.state.racers.filter(car => car.id !== owner.id && !car.finished);
    if (!others.length) return null;
    const ahead = others.filter(car => car.s > owner.s).sort((a, b) => a.s - b.s)[0];
    const target = ahead ?? [...others].sort((a, b) => b.s - a.s)[0];
    if (!target || this.state.magnets.some(action => action.phase !== 'done' && Math.abs(action.fixedX - target.x) < 2)) return null;
    const traffic = this.state.traffic.filter(car => !car.maneuverId && car.s > target.s + 8 && car.s < target.s + 85)
      .sort((a, b) => a.s - b.s)[0];
    if (!traffic) return null;
    const fixedX = clamp(target.x + target.vx * 1.2, -3.05, 3.05);
    if (!this.safeMagnetZone(traffic, fixedX)) return null;
    traffic.maneuverId = `magnet-${++this.magnetSerial}`;
    traffic.warning = C.MAGNET_WARNING; traffic.indicator = C.MAGNET_WARNING + C.MAGNET_MANEUVER;
    this.event(owner, 'magnet', 'warning: one-second indicator before maneuver', {
      prize: 'magnet', target: target.id, trafficId: traffic.id,
    });
    return {
      id: traffic.maneuverId, owner: owner.id, target: target.id, trafficId: traffic.id,
      phase: 'warning', timer: C.MAGNET_WARNING, fixedX, startX: traffic.x, eventLogged: true,
    };
  }

  private safeMagnetZone(traffic: TrafficCar, fixedX: number): boolean {
    const vehicles: Array<Racer | TrafficCar> = [...this.state.racers, ...this.state.traffic];
    return !vehicles.some(car => car !== traffic && car.s > traffic.s - 8 && car.s < traffic.s + 15 && Math.abs(car.x - fixedX) < 1.7);
  }

  private resolveGifts(): void {
    const movements = this.state.racers.map(car => ({
      id: car.id, s0: car.previousS, s1: car.s, x0: car.previousX, x1: car.x,
      width: car.width, length: car.length,
    }));
    for (const gift of this.state.gifts) {
      if (gift.claimedBy) continue;
      const result = claim(gift, movements, this.claimed);
      if (result) {
        const winner = this.state.racers.find(car => car.id === result.id)!;
        gift.claimedBy = winner.id; gift.claimTime = this.state.time - C.FIXED_STEP + result.fraction * C.FIXED_STEP;
        winner.pickups++;
        this.event(winner, 'pickup', 'first physical contact; one owner', {
          giftId: gift.id, giftX: gift.x, prize: gift.prize,
        });
        if (gift.prize === 'turbo') {
          winner.turbo = C.TURBO_DURATION;
          this.event(winner, 'turbo', 'target speed +15% for 2.5 s', { giftId: gift.id, prize: gift.prize });
        } else if (gift.prize === 'shield') {
          winner.shield = C.SHIELD_DURATION; winner.shieldUsed = false;
          this.event(winner, 'shield', 'one collision penalty protected for 3 s', { giftId: gift.id, prize: gift.prize });
        } else {
          winner.magnetPending = C.MAGNET_WAIT;
        }
        continue;
      }
      const player = this.player;
      if (!gift.missedByPlayer && player.previousS < gift.s && player.s >= gift.s) {
        gift.missedByPlayer = true;
        this.event(player, 'miss', 'passed without contact; no reward', { giftId: gift.id, giftX: gift.x });
      }
    }
  }

  private resolveContacts(): void {
    const cars: Array<Racer | TrafficCar> = [...this.state.racers, ...this.state.traffic];
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      const minS = (a.length + b.length) * .5;
      const minX = (a.width + b.width) * .5;
      let gapS = b.s - a.s, gapX = b.x - a.x;
      let overlapS = minS - Math.abs(gapS), overlapX = minX - Math.abs(gapX);
      if (overlapS <= 0 || overlapX <= 0) {
        const oldGap = b.previousS - a.previousS;
        const newGap = gapS;
        const denominator = oldGap - newGap;
        if (Math.abs(denominator) < 1e-8) continue;
        const fraction = clamp(oldGap / denominator, 0, 1);
        const oldX = b.previousX - a.previousX;
        const atCrossX = oldX + (gapX - oldX) * fraction;
        if (oldGap * newGap > 0 || Math.abs(atCrossX) >= minX) continue;
        overlapS = .01; overlapX = minX - Math.abs(atCrossX);
      }
      const first = isTraffic(a) ? null : a;
      const second = isTraffic(b) ? null : b;
      const pair = `${a.id}|${b.id}`;
      const aCool = a.contactCooldowns[pair] ?? 0, bCool = b.contactCooldowns[pair] ?? 0;
      const penalize = aCool <= 0 && bCool <= 0;
      // A small lateral overlap is a side scrape, not a permanent rear-end lock.
      // Separating both bodies also gives a car pinned at the kerb a physical exit.
      if (overlapS < overlapX * 1.35 && Math.abs(gapX) < minX * .65) {
        const rear = a.s < b.s ? a : b;
        const front = rear === a ? b : a;
        const impact = Math.max(0, rear.speed - front.speed);
        rear.s = front.s - minS - .015;
        rear.vx += rear.x < front.x ? -.35 : .35;
        if (penalize) {
          this.contactPenalty(rear, Math.max(.55, .82 - impact * .018), front);
          this.contactPenalty(front, .97, rear);
        }
      } else {
        const direction = gapX === 0 ? (a.previousX <= b.previousX ? 1 : -1) : Math.sign(gapX);
        const shift = Math.min(.16, overlapX * .5 + .006);
        a.x = clamp(a.x - direction * shift, -4.25, 4.25);
        b.x = clamp(b.x + direction * shift, -4.25, 4.25);
        a.vx -= direction * .3; b.vx += direction * .3;
        if (penalize) {
          this.contactPenalty(a, .93, b);
          this.contactPenalty(b, .93, a);
        }
      }
      if (penalize) {
        a.contactCooldowns[pair] = C.CONTACT_COOLDOWN;
        b.contactCooldowns[pair] = C.CONTACT_COOLDOWN;
        const reporter = first ?? second;
        if (reporter) {
          const other = reporter === a ? b : a;
          this.event(reporter, 'contact', isTraffic(other) ? `solid contact with ${other.model}` : 'solid racer contact', {
            target: isTraffic(other) ? undefined : other.id,
            trafficId: isTraffic(other) ? other.id : undefined,
          });
        }
      }
    }
    for (const car of this.state.racers) car.targetX = clamp(car.targetX, C.PLAYER_MIN_X, C.PLAYER_MAX_X);
  }

  private contactPenalty(car: Racer | TrafficCar, factor: number, other: Racer | TrafficCar): void {
    if (!isTraffic(car) && car.shield > 0 && !car.shieldUsed) {
      car.shieldUsed = true; car.shield = 0;
      this.event(car, 'shield', 'sphere absorbed one collision penalty; body remained solid', {
        prize: 'shield', target: isTraffic(other) ? undefined : other.id,
        trafficId: isTraffic(other) ? other.id : undefined,
      });
      return;
    }
    car.speed = Math.max(0, car.speed * factor);
  }

  private resolveCrossings(): void {
    for (const car of this.state.racers) {
      for (const crossing of crossings(car.previousS, car.s)) {
        const time = this.state.time - C.FIXED_STEP + crossing.fraction * C.FIXED_STEP;
        if (crossing.finish && !car.finished) {
          car.finished = true; car.finishTime = time;
          car.finishPlace = this.state.racers.filter(other => other.finished).length;
          this.event(car, 'finish', 'front bumper crossed 1800 m', { place: car.finishPlace });
          if (car.id === 'rose') this.finishPlayer(time);
        } else if (!crossing.finish) {
          this.event(car, 'lap', 'entered lap 2 without resetting state', { place: this.place() });
        }
      }
    }
  }

  private finishPlayer(time: number): void {
    const place = this.player.finishPlace ?? this.place();
    const winner = this.state.racers.filter(car => car.finishTime !== null).sort((a, b) => a.finishTime! - b.finishTime!)[0];
    const gap = Math.max(0, time - (winner?.finishTime ?? time));
    const result: FinishResult = { seed: this.initialSeed, place, time, gap, events: this.state.events };
    this.state.finishResult = result;
    this.state.finishShownAt = this.state.time;
    this.state.phase = 'finished';
  }

  /** Deterministic diagnostics for the same code used by the real Play button. */
  diagnostics() {
    return {
      phase: this.state.phase, seed: this.initialSeed, time: this.state.time, countdown: this.state.countdown,
      playerS: this.player.s, playerX: this.player.x, playerTargetX: this.player.targetX,
      speedKmh: this.player.speed * 3.6, lap: lapAt(this.player.s), place: this.place(),
      progress: clamp(this.player.s / FINISH, 0, 1), events: this.state.events,
      finishResult: this.state.finishResult, visibleGift: this.visibleGift(),
      racers: this.state.racers, traffic: this.state.traffic, magnets: this.state.magnets,
      gifts: this.state.gifts,
      activeSessions: 1,
    };
  }
}

export { wrap, signedGap };
