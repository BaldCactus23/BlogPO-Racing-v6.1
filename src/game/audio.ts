/** Local WebAudio soundscape; no downloads and no autoplay before a user gesture. */
export class RaceAudio {
  enabled = false;
  readonly eventLog: string[] = [];
  private context: AudioContext | null = null;
  private engine: OscillatorNode | null = null;
  private gain: GainNode | null = null;

  async toggle(): Promise<boolean> {
    if (!this.context) {
      const AudioCtor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return false;
      this.context = new AudioCtor();
      this.engine = this.context.createOscillator();
      this.engine.type = 'sawtooth';
      this.gain = this.context.createGain();
      this.gain.gain.value = 0;
      this.engine.connect(this.gain).connect(this.context.destination);
      this.engine.start();
    }
    this.enabled = !this.enabled;
    if (this.enabled) await this.context.resume();
    this.gain?.gain.setTargetAtTime(this.enabled ? .022 : 0, this.context.currentTime, .06);
    return this.enabled;
  }

  update(speed: number, running: boolean): void {
    if (!this.context || !this.engine || !this.gain) return;
    this.engine.frequency.setTargetAtTime(48 + speed * 2.2, this.context.currentTime, .05);
    this.gain.gain.setTargetAtTime(this.enabled && running ? .022 : 0, this.context.currentTime, .08);
  }

  private tone(from: number, to: number, duration: number, volume: number, type: OscillatorType = 'sine'): void {
    if (!this.enabled || !this.context) return;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    const now = this.context.currentTime;
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, now);
    oscillator.frequency.exponentialRampToValueAtTime(to, now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(.0001, now + duration + .02);
    oscillator.connect(gain).connect(this.context.destination);
    oscillator.start(); oscillator.stop(now + duration + .03);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  effect(kind: 'pickup' | 'turbo' | 'shield' | 'magnet' | 'contact'): void {
    if (!this.enabled) return;
    this.eventLog.push(kind);
    if (this.eventLog.length > 80) this.eventLog.shift();
    if (kind === 'pickup') this.tone(660, 1100, .18, .045);
    else if (kind === 'turbo') this.tone(180, 920, .3, .04, 'sawtooth');
    else if (kind === 'shield') this.tone(980, 420, .22, .045);
    else if (kind === 'magnet') this.tone(240, 640, .32, .035, 'triangle');
    else this.tone(120, 55, .12, .055, 'square');
  }

  prize(): void { this.effect('pickup'); }

  dispose(): void {
    this.enabled = false;
    try { this.engine?.stop(); } catch { /* already stopped */ }
    this.engine?.disconnect(); this.gain?.disconnect();
    void this.context?.close();
    this.context = null;
    this.engine = null;
    this.gain = null;
  }
}
