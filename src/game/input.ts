import { RACE_CONFIG } from './config';

const LEFT = new Set(['KeyA', 'ArrowLeft']);
const RIGHT = new Set(['KeyD', 'ArrowRight']);
const FORWARD = new Set(['KeyW', 'ArrowUp']);
const BACK = new Set(['KeyS', 'ArrowDown']);

/** Relative one-pointer steering. Releasing never recentres the car. */
export class Input {
  targetX = 0;
  moveX = 0;
  moveZ = 0;
  private pointerId: number | null = null;
  private previousX = 0;
  private deadZoneX = 0;
  private readonly held = new Set<string>();
  readonly actions = new Set<string>();
  private readonly teardown: Array<() => void> = [];

  constructor(private readonly target: HTMLElement) {
    const on = <T extends Event>(element: Window | Document | HTMLElement, name: string,
      handler: (event: T) => void, options?: AddEventListenerOptions) => {
      const fn = handler as EventListener;
      element.addEventListener(name, fn, options);
      this.teardown.push(() => element.removeEventListener(name, fn, options));
    };
    on<PointerEvent>(target, 'pointerdown', (event) => {
      if (!event.isPrimary || this.pointerId !== null || event.button !== 0) return;
      this.pointerId = event.pointerId;
      this.previousX = event.clientX;
      this.deadZoneX = 0;
      target.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    }, { passive: false });
    on<PointerEvent>(target, 'pointermove', (event) => {
      if (event.pointerId !== this.pointerId) return;
      const dx = event.clientX - this.previousX;
      this.previousX = event.clientX;
      this.deadZoneX += dx;
      if (Math.abs(this.deadZoneX) < RACE_CONFIG.STEER_DEAD_ZONE_PX) return;
      const usable = this.deadZoneX - Math.sign(this.deadZoneX) * RACE_CONFIG.STEER_DEAD_ZONE_PX;
      this.deadZoneX = Math.sign(this.deadZoneX) * RACE_CONFIG.STEER_DEAD_ZONE_PX;
      const rect = target.getBoundingClientRect();
      const metres = usable / Math.max(1, rect.width * RACE_CONFIG.DRAG_FRACTION) * RACE_CONFIG.DRAG_METRES;
      this.targetX = this.clamp(this.targetX + metres);
      event.preventDefault();
    }, { passive: false });
    const release = (event: PointerEvent) => {
      if (event.pointerId !== this.pointerId) return;
      this.pointerId = null;
      this.deadZoneX = 0;
    };
    on<PointerEvent>(target, 'pointerup', release);
    on<PointerEvent>(target, 'pointercancel', release);
    on<PointerEvent>(target, 'lostpointercapture', release);
    on<KeyboardEvent>(window, 'keydown', (event) => {
      if (!event.repeat) this.actions.add(event.code);
      this.held.add(event.code);
      this.axes();
      if (LEFT.has(event.code) || RIGHT.has(event.code) || FORWARD.has(event.code) || BACK.has(event.code) || event.code === 'Space') event.preventDefault();
    });
    on<KeyboardEvent>(window, 'keyup', (event) => { this.held.delete(event.code); this.axes(); });
    on(window, 'blur', () => this.reset());
    on(document, 'visibilitychange', () => { if (document.hidden) this.reset(); });
  }

  update(dt: number): void {
    if (this.moveX) this.targetX = this.clamp(this.targetX + this.moveX * RACE_CONFIG.KEY_STEER_SPEED * dt);
  }

  consumeAction(code: string): boolean {
    const found = this.actions.has(code);
    this.actions.delete(code);
    return found;
  }

  clearActions(): void { this.actions.clear(); }
  syncTarget(x: number): void { this.targetX = this.clamp(x); }

  private clamp(value: number): number {
    return Math.max(RACE_CONFIG.PLAYER_MIN_X, Math.min(RACE_CONFIG.PLAYER_MAX_X, value));
  }

  private axes(): void {
    this.moveX = Number([...this.held].some(key => RIGHT.has(key))) - Number([...this.held].some(key => LEFT.has(key)));
    this.moveZ = Number([...this.held].some(key => FORWARD.has(key))) - Number([...this.held].some(key => BACK.has(key)));
  }

  private reset(): void {
    this.held.clear();
    this.pointerId = null;
    this.deadZoneX = 0;
    this.moveX = this.moveZ = 0;
    this.actions.clear();
  }

  dispose(): void {
    this.teardown.splice(0).forEach(off => off());
    this.reset();
  }
}
