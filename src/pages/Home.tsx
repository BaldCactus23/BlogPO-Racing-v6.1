import { useEffect, useRef, useState } from 'react';
import { commandGame, startGame, stopGame } from '@/game/boot';
import type { FinishResult, RacePhase, RaceTelemetry } from '@/game/types';

const INITIAL: RaceTelemetry = {
  speedKmh: 0, distance: 0, lap: 1, place: 3, progress: 0, countdown: 0,
  turbo: 0, shield: 0, magnet: 0, fps: 0,
};

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<RacePhase>('title');
  const [ready, setReady] = useState(false);
  const [sound, setSound] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<FinishResult | null>(null);
  const [telemetry, setTelemetry] = useState<RaceTelemetry>(INITIAL);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('verify');
    const requestedSeed = Number(params.get('seed'));
    startGame(canvas, {
      seed: params.has('seed') && Number.isFinite(requestedSeed) ? requestedSeed >>> 0 : undefined,
      opponentCount: mode === 'clean' || mode === 'grid' ? 0 : 4,
      trafficCount: mode === 'clean' || mode === 'grid' ? 0 : 8,
      gifts: mode !== 'clean' && mode !== 'grid',
      quality: params.get('quality') === 'low' ? 0.6666666666666666 : 1,
      onPhase: value => { setPhase(value); if (value === 'running') setResult(null); },
      onReady: () => setReady(true),
      onSound: setSound,
      onError: setError,
      onFinish: setResult,
      onTelemetry: setTelemetry,
    });
    return () => stopGame();
  }, []);

  const racing = phase === 'running' || phase === 'paused';
  return (
    <main id="game-root">
      <canvas id="game-canvas" ref={canvasRef} aria-label="BlogPO Racing — Лимонная бухта" />
      <div id="ui-overlay">
        {racing && <>
          <section className="race-hud" aria-label="Состояние заезда">
            <div className="hud-place"><small>МЕСТО</small><strong>{telemetry.place}<span>/5</span></strong></div>
            <div className="hud-speed"><strong>{Math.round(telemetry.speedKmh)}</strong><small>км/ч</small></div>
            <div className="hud-lap">Круг {telemetry.lap}/2 · {Math.round(telemetry.distance)} м</div>
            <div className="progress-track"><i style={{ width: `${telemetry.progress * 100}%` }} /></div>
          </section>
          <div className="bonus-bar">
            {telemetry.turbo > 0 && <span>⚡ Турбо {telemetry.turbo.toFixed(1)}</span>}
            {telemetry.shield > 0 && <span>◉ Щит {telemetry.shield.toFixed(1)}</span>}
            {telemetry.magnet > 0 && <span>⌁ Магнит</span>}
          </div>
        </>}
        {phase === 'running' && telemetry.countdown > 0 && <div className="countdown">{Math.max(1, Math.ceil(telemetry.countdown))}</div>}
        {phase === 'title' && <section className="title-block" aria-label="Главное меню">
          <div className="eyebrow">BLOGPO RACING · V6.1</div>
          <h1>Лимонная<br />бухта</h1>
          <p>Два круга по живому побережью.<br />Один палец — вся дорога.</p>
        </section>}
        {!ready && !error && <div className="loading">Загружаем объёмную Лимонную бухту…</div>}
        {error && <div className="error" role="alert">Не удалось загрузить игру: {error}</div>}
        {phase === 'title' && ready && <section className="menu-panel">
          <button className="primary" onClick={() => commandGame('play')}>Играть <span>→</span></button>
          <div className="menu-row">
            <button onClick={() => commandGame('sound')}>{sound ? 'Звук: вкл.' : 'Звук: выкл.'}</button>
            <button onClick={() => commandGame('newRace')}>Новая раскладка</button>
          </div>
          <p className="control-hint">Авторазгон · Веди пальцем или мышью<br />A / D — на клавиатуре · Esc — пауза</p>
        </section>}
        {racing && ready && <div className="race-actions">
          <button aria-label="Звук" onClick={() => commandGame('sound')}>{sound ? '♪' : '×'}</button>
          <button aria-label="Пауза" onClick={() => commandGame('pause')}>{phase === 'paused' ? '▶' : 'Ⅱ'}</button>
        </div>}
        {phase === 'paused' && <section className="pause-panel">
          <div className="eyebrow">ЗАЕЗД ОСТАНОВЛЕН</div><h2>Пауза</h2>
          <button className="primary" onClick={() => commandGame('pause')}>Продолжить</button>
          <button onClick={() => commandGame('repeat')}>Повторить раскладку</button>
          <button className="quiet" onClick={() => commandGame('exit')}>Выйти в меню</button>
        </section>}
        {phase === 'finished' && <section className="finish-panel">
          <div className="eyebrow">ФИНИШ · 1800 М</div>
          <h2>{result?.place ?? telemetry.place}<span>/5</span></h2>
          <p>{result ? `${result.time.toFixed(3)} с · отставание ${result.gap.toFixed(3)} с` : 'Заезд завершён'}</p>
          <button className="primary" onClick={() => commandGame('repeat')}>Повторить раскладку</button>
          <button onClick={() => commandGame('newRace')}>Новая гонка</button>
          <button className="quiet" onClick={() => commandGame('exit')}>В меню</button>
        </section>}
      </div>
    </main>
  );
}
