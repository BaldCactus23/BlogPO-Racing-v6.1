import { describe, expect, it } from 'vitest';
import { RaceSimulation } from './simulation';
import { FINISH, LAP } from './circuit';
import type { RaceOptions, RacerId } from './types';

const STEP = 1 / 60;
const quiet = { countdown: false, opponentCount: 0, trafficCount: 0, gifts: false } as const;

function running(seed = 812, options: RaceOptions = quiet) {
  const sim = new RaceSimulation(seed, options);
  sim.start();
  return sim;
}

function advance(sim: RaceSimulation, seconds: number, target = 0) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) sim.step(STEP, target);
}

function finish(sim: RaceSimulation, target: (time: number) => number = () => 0) {
  for (let i = 0; i < 8000 && sim.state.phase !== 'finished'; i++) sim.step(STEP, target(sim.state.time));
  expect(sim.state.finishResult).not.toBeNull();
  return sim.state.finishResult!;
}

function oneGift(sim: RaceSimulation, prize: 'turbo' | 'shield' | 'magnet') {
  sim.state.gifts = [{ id: 'test-gift', s: 0, x: 0, width: 1.1, length: 1.1, prize, claimedBy: null, claimTime: null, missedByPlayer: false }];
}

describe('Race grid and fixed-step driving', () => {
  it.each([0, 1, 2, 3, 4] as const)('creates exactly the requested opponents: %i', opponentCount => {
    const sim = new RaceSimulation(1, { opponentCount });
    const expected: RacerId[][] = [['rose'], ['gold', 'rose'], ['gold', 'mint', 'rose'], ['gold', 'mint', 'rose', 'lilac'], ['gold', 'mint', 'rose', 'lilac', 'sky']];
    expect(sim.state.racers.map(car => car.id)).toEqual(expected[opponentCount]);
  });

  it('starts the player third of five and never ranks traffic', () => {
    const sim = new RaceSimulation(1);
    expect(sim.place()).toBe(3);
    expect(sim.state.racers).toHaveLength(5);
    expect(sim.state.traffic).toHaveLength(8);
    expect(sim.state.gifts).toHaveLength(10);
  });

  it('does not move during the countdown', () => {
    const sim = new RaceSimulation(1);
    sim.start();
    advance(sim, 2);
    expect(sim.player.s).toBe(0);
    expect(sim.player.speed).toBe(0);
    expect(sim.state.countdown).toBeGreaterThan(0);
    advance(sim, .4);
    expect(sim.player.speed).toBeGreaterThan(0);
  });

  it('accelerates to the Codex measurements at two and five seconds', () => {
    const sim = running();
    advance(sim, 2);
    expect(sim.player.speed * 3.6).toBeGreaterThan(47);
    expect(sim.player.speed * 3.6).toBeLessThan(55);
    expect(sim.player.s).toBeGreaterThan(12);
    advance(sim, 3);
    expect(sim.player.speed * 3.6).toBeGreaterThan(101);
    expect(sim.player.speed * 3.6).toBeLessThan(110);
  });

  it('crosses 90 percent of a 2.35 m gesture in 0.45–0.70 s while moving', () => {
    const sim = running();
    advance(sim, 2);
    advance(sim, .45, 2.35);
    expect(sim.player.x).toBeGreaterThan(1.65);
    expect(sim.player.x).toBeLessThan(2.35);
    advance(sim, .25, 2.35);
    expect(sim.player.x).toBeGreaterThanOrEqual(2.35 * .9);
  });

  it('keeps the car within both road edges under sustained input', () => {
    const sim = running();
    advance(sim, 12, 100);
    expect(sim.player.x).toBeLessThanOrEqual(4.33);
    advance(sim, 12, -100);
    expect(sim.player.x).toBeGreaterThanOrEqual(-4.33);
  });

  it('rejects a variable simulation timestep', () => {
    expect(() => running().step(.5)).toThrow('fixed 1/60');
  });
});

describe('Laps, gifts and reproducibility', () => {
  it('finishes only after two 900 m laps and retains cumulative distance', () => {
    const sim = running();
    const result = finish(sim);
    expect(sim.player.s).toBeGreaterThanOrEqual(FINISH);
    expect(sim.state.events.filter(event => event.racer === 'rose' && event.type === 'lap')).toHaveLength(1);
    expect(sim.state.events.find(event => event.racer === 'rose' && event.type === 'lap')?.s).toBeGreaterThanOrEqual(LAP);
    expect(result.time).toBeGreaterThan(55);
    expect(result.time).toBeLessThan(70);
  });

  it('does not allow a negative grid position to trigger an early crossing', () => {
    const sim = running();
    sim.player.s = sim.player.previousS = -20;
    finish(sim);
    expect(sim.state.events.filter(event => event.racer === 'rose' && event.type === 'lap')).toHaveLength(1);
    expect(sim.state.finishResult!.time).toBeGreaterThan(56);
  });

  it('records a missed box without awarding a prize', () => {
    const sim = running(12, { ...quiet, gifts: true });
    sim.state.gifts = [{ id: 'far-right', s: 10, x: 3, width: 1.1, length: 1.1, prize: 'turbo', claimedBy: null, claimTime: null, missedByPlayer: false }];
    advance(sim, 2.5);
    expect(sim.state.events.filter(event => event.type === 'miss')).toHaveLength(1);
    expect(sim.player.pickups).toBe(0);
    expect(sim.player.turbo).toBe(0);
  });

  it('gives a box to one first-contact owner regardless of racer array order', () => {
    for (const reverse of [false, true]) {
      const sim = running(41, { ...quiet, opponentCount: 1 });
      oneGift(sim, 'shield');
      if (reverse) sim.state.racers.reverse();
      for (const car of sim.state.racers) {
        car.previousS = car.s = 0;
        car.previousX = car.x = 0;
      }
      (sim as unknown as { resolveGifts: () => void }).resolveGifts();
      expect(sim.state.gifts[0].claimedBy).toBe('gold');
      expect(sim.state.racers.reduce((sum, car) => sum + car.pickups, 0)).toBe(1);
      (sim as unknown as { resolveGifts: () => void }).resolveGifts();
      expect(sim.state.racers.reduce((sum, car) => sum + car.pickups, 0)).toBe(1);
    }
  });

  it('keeps hidden prizes out of bot steering decisions', () => {
    const a = running(812, { ...quiet, opponentCount: 4, gifts: true });
    const b = running(812, { ...quiet, opponentCount: 4, gifts: true });
    b.state.gifts.forEach(gift => { gift.prize = gift.prize === 'turbo' ? 'magnet' : 'turbo'; });
    advance(a, 3);
    advance(b, 3);
    expect(b.state.racers.map(car => [car.id, car.s, car.x, car.targetX]))
      .toEqual(a.state.racers.map(car => [car.id, car.s, car.x, car.targetX]));
  });

  it('reproduces finish time and event log for the same seed and inputs', () => {
    const target = (time: number) => time < 5 ? -2.35 : time < 10 ? 2.35 : 0;
    const a = running(995, { countdown: false });
    const b = running(995, { countdown: false });
    expect(finish(a, target)).toEqual(finish(b, target));
  });

  it('resolves a same-step photo finish by interpolated crossing time', () => {
    const sim = running(1, { ...quiet, opponentCount: 1 });
    const gold = sim.state.racers.find(car => car.id === 'gold')!;
    Object.assign(sim.player, { s: FINISH - .4, previousS: FINISH - .4, x: -3, targetX: -3, speed: 34 });
    Object.assign(gold, { s: FINISH - .2, previousS: FINISH - .2, x: 3, targetX: 3, speed: 34 });
    sim.step(STEP, -3);
    expect(sim.state.finishResult?.place).toBe(2);
    expect(sim.state.finishResult!.time).toBeGreaterThan(0);
    expect(sim.state.finishResult!.time).toBeLessThan(STEP);
    expect(sim.state.finishResult!.gap).toBeGreaterThan(0);
  });
});

describe('Prizes and solid contacts', () => {
  it('applies turbo to the actual drive model for 2.5 seconds', () => {
    const sim = running(4, { ...quiet, gifts: true });
    oneGift(sim, 'turbo');
    sim.step(STEP);
    expect(sim.player.turbo).toBeCloseTo(2.5);
    expect(sim.state.events.some(event => event.type === 'turbo' && event.racer === 'rose')).toBe(true);
    advance(sim, 1.8);
    expect(sim.player.goal).toBeGreaterThan(34);
    advance(sim, .8);
    expect(sim.player.turbo).toBe(0);
  });

  it('moves measurably faster and farther with turbo during the same lane change', () => {
    const plain = running(19);
    const boosted = running(19);
    advance(plain, 2);
    advance(boosted, 2);
    boosted.player.turbo = 2.5;
    const plainStart = plain.player.s;
    const boostedStart = boosted.player.s;
    advance(plain, 1, 2.35);
    advance(boosted, 1, 2.35);
    expect(boosted.player.speed).toBeGreaterThan(plain.player.speed);
    expect(boosted.player.s - boostedStart).toBeGreaterThan(plain.player.s - plainStart);
    const plainOneSecond = plain.player.s - plainStart;
    const boostedOneSecond = boosted.player.s - boostedStart;
    advance(plain, 1, 2.35);
    advance(boosted, 1, 2.35);
    expect(boosted.player.speed).toBeGreaterThan(plain.player.speed);
    expect(boosted.player.s - boostedStart - boostedOneSecond)
      .toBeGreaterThan(plain.player.s - plainStart - plainOneSecond);
    advance(boosted, .6, 2.35);
    expect(boosted.player.turbo).toBe(0);
    // The boosted car is farther along the bend, so curvature may lower its base goal.
    expect(boosted.player.goal).toBeLessThanOrEqual(34);
  });

  it('absorbs exactly one contact penalty with shield but preserves solidity', () => {
    for (const shielded of [true, false]) {
      const sim = running(4, { ...quiet, trafficCount: 1 });
      Object.assign(sim.player, { s: 20, previousS: 20, speed: 24, shield: shielded ? 3 : 0 });
      Object.assign(sim.state.traffic[0], { s: 21, previousS: 21, x: 0, previousX: 0, speed: 8, targetSpeed: 8 });
      sim.step(STEP);
      if (shielded) {
        expect(sim.player.shield).toBe(0);
        expect(sim.player.shieldUsed).toBe(true);
        expect(sim.state.events.some(event => event.type === 'shield' && event.outcome.includes('absorbed'))).toBe(true);
      } else {
        expect(sim.player.speed).toBeLessThan(23);
      }
      expect(sim.player.s).toBeLessThan(sim.state.traffic[0].s);
    }
  });

  it('separates side contacts and contacts across the lap seam', () => {
    const sim = running(4, { ...quiet, opponentCount: 1 });
    const gold = sim.state.racers.find(car => car.id === 'gold')!;
    Object.assign(sim.player, { s: LAP - .2, previousS: LAP - .2, x: 0, previousX: 0, speed: 20 });
    Object.assign(gold, { s: LAP + .2, previousS: LAP + .2, x: 0, previousX: 0, speed: 20 });
    (sim as unknown as { resolveContacts: () => void }).resolveContacts();
    expect(sim.player.s).toBeLessThan(gold.s);
    Object.assign(sim.player, { s: 30, previousS: 30, x: 0, previousX: 0, speed: 20 });
    Object.assign(gold, { s: 30, previousS: 30, x: 1.5, previousX: 1.5, speed: 20 });
    (sim as unknown as { resolveContacts: () => void }).resolveContacts();
    expect(Math.abs(gold.x - sim.player.x)).toBeGreaterThan(1.5);
  });

  it('warns for one second before a real traffic magnet maneuver', () => {
    const sim = running(4, { ...quiet, opponentCount: 1, trafficCount: 1 });
    const gold = sim.state.racers.find(car => car.id === 'gold')!;
    Object.assign(gold, { s: 12, x: -1.8, targetX: -1.8 });
    Object.assign(sim.state.traffic[0], { s: 45, x: -2.65, previousX: -2.65, targetX: -2.65 });
    sim.player.magnetPending = 2;
    sim.step(STEP);
    const action = sim.state.magnets[0];
    expect(action.target).toBe('gold');
    expect(action.phase).toBe('warning');
    expect(sim.state.traffic[0].indicator).toBeGreaterThan(1);
    expect(sim.state.traffic[0].targetX).toBe(-2.65);
    advance(sim, 1.1);
    expect(sim.state.traffic[0].targetX).toBeCloseTo(action.fixedX);
  });

  it('falls back to a short blue thrust when no magnet target exists', () => {
    const sim = running();
    sim.player.magnetPending = STEP;
    sim.step(STEP);
    expect(sim.player.boost).toBeCloseTo(1.2);
    expect(sim.state.events.at(-1)?.type).toBe('fallback');
  });
});


describe('Regression: partial side overlap cannot gridlock a racer', () => {
  it('finishes the formerly stuck left-edge seed', () => {
    const sim = running(8919, { countdown: false });
    const result = finish(sim, () => -4.2);
    expect(result.time).toBeLessThan(125);
    expect(sim.player.s).toBeGreaterThanOrEqual(FINISH);
  });
});


describe('Acceptance regressions: seams, repeated contacts and bot magnets', () => {
  it('keeps an active prize and race position across 899 → 901 m', () => {
    const sim = running(71, { ...quiet, opponentCount: 1 });
    Object.assign(sim.player, { s: 899.8, previousS: 899.8, speed: 34, turbo: 2 });
    const before = sim.place();
    sim.step(STEP, 0);
    expect(sim.player.s).toBeGreaterThan(LAP);
    expect(sim.player.s).toBeLessThan(902);
    expect(sim.player.turbo).toBeGreaterThan(0);
    expect(sim.state.events.filter(event => event.racer === 'rose' && event.type === 'lap')).toHaveLength(1);
    expect(sim.place()).toBe(before);
  });

  it('allows a clean taxi overtake, absorbs one hit, then penalizes the next hit', () => {
    const sim = running(81, { ...quiet, trafficCount: 2 });
    const taxi = sim.state.traffic[1];
    expect(taxi.model).toBe('taxi');

    Object.assign(sim.player, { s: 22, previousS: 22, x: -3, previousX: -3, speed: 24 });
    Object.assign(taxi, { s: 21, previousS: 21, x: 3, previousX: 3, targetX: 3, speed: 8, targetSpeed: 8 });
    sim.step(STEP, -3);
    expect(sim.player.s).toBeGreaterThan(taxi.s);
    expect(sim.player.speed).toBeGreaterThan(24);
    expect(sim.state.events.filter(event => event.type === 'contact')).toHaveLength(0);

    Object.assign(sim.player, { s: 20, previousS: 20, x: 0, previousX: 0, targetX: 0, speed: 24, shield: 3 });
    Object.assign(taxi, { s: 21, previousS: 21, x: 0, previousX: 0, targetX: 0, speed: 8, targetSpeed: 8 });
    sim.step(STEP);
    expect(sim.player.shieldUsed).toBe(true);
    const contacts = sim.state.events.filter(event => event.type === 'contact').length;
    expect(contacts).toBe(1);
    expect(sim.state.events.at(-1)?.outcome).toContain('taxi');
    const speed = sim.player.speed;
    (sim as unknown as { resolveContacts: () => void }).resolveContacts();
    expect(sim.state.events.filter(event => event.type === 'contact')).toHaveLength(contacts);
    expect(sim.player.speed).toBe(speed);
    Object.assign(sim.player, { s: taxi.s - 1, previousS: taxi.s - 1, speed: 24, shield: 0, contactCooldowns: {} });
    taxi.contactCooldowns = {};
    sim.step(STEP);
    expect(sim.player.speed).toBeLessThan(23);
  });

  it('moves a real traffic car after a bot-versus-bot magnet warning on lap two', () => {
    const sim = running(91, { ...quiet, opponentCount: 2, trafficCount: 1 });
    const gold = sim.state.racers.find(car => car.id === 'gold')!;
    const mint = sim.state.racers.find(car => car.id === 'mint')!;
    const traffic = sim.state.traffic[0];
    Object.assign(sim.player, { s: 880, previousS: 880 });
    Object.assign(gold, { s: 900, previousS: 900, magnetPending: 2 });
    Object.assign(mint, { s: 912, previousS: 912, x: -1.8, targetX: -1.8 });
    Object.assign(traffic, { s: 945, previousS: 945, x: -2.65, previousX: -2.65, targetX: -2.65 });
    sim.step(STEP);
    const action = sim.state.magnets[0];
    expect(action.owner).toBe('gold');
    expect(action.target).toBe('mint');
    expect(action.phase).toBe('warning');
    expect(traffic.targetX).toBe(-2.65);
    advance(sim, 1.1);
    expect(traffic.targetX).toBeCloseTo(action.fixedX);
    advance(sim, 1.1);
    expect(action.phase).toBe('done');
    expect(Math.abs(traffic.x - action.fixedX)).toBeLessThan(.3);
  });

  it('shows no more than one unclaimed box in the renderer query', () => {
    const sim = running(101, { countdown: false });
    sim.start();
    sim.state.gifts[0].s = 10;
    const visible = sim.visibleGift();
    expect(visible).not.toBeNull();
    expect(sim.state.gifts.filter(gift => gift.id === visible!.id)).toHaveLength(1);
    for (const gift of sim.state.gifts) {
      if (gift !== visible) expect(gift === sim.visibleGift()).toBe(false);
    }
  });
});
