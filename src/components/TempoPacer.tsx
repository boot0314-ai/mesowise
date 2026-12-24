import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { playTempoTick, triggerSubtleHaptic, unlockAudioContext } from '../utils/device';

interface TempoPacerProps {
  soundEnabled: boolean;
  onClose: () => void;
}

type CadenceKey = '3-1-1' | '4-1-1' | '2-1-1';

const CADENCES: Record<CadenceKey, { lower: number; pause: number; lift: number; label: string }> = {
  '3-1-1': { lower: 3, pause: 1, lift: 1, label: '3-1-1 Masters' },
  '4-1-1': { lower: 4, pause: 1, lift: 1, label: '4-1-1 Rehab' },
  '2-1-1': { lower: 2, pause: 1, lift: 1, label: '2-1-1 Crisp' },
};

export function TempoPacer({ soundEnabled, onClose }: TempoPacerProps) {
  const [cadence, setCadence] = useState<CadenceKey>('3-1-1');
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const startTimeRef = useRef<number | null>(null);
  const baseElapsedRef = useRef<number>(0);
  const lastPhaseRef = useRef<string>('lower');

  const cfg = CADENCES[cadence];
  const cycleMs = (cfg.lower + cfg.pause + cfg.lift) * 1000;

  useEffect(() => {
    if (!running) {
      startTimeRef.current = null;
      return;
    }
    startTimeRef.current = Date.now();
    const tick = () => {
      if (startTimeRef.current === null) return;
      setElapsedMs(baseElapsedRef.current + (Date.now() - startTimeRef.current));
    };
    const id = window.setInterval(tick, 80);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      if (startTimeRef.current !== null) {
        baseElapsedRef.current += Date.now() - startTimeRef.current;
        startTimeRef.current = null;
      }
    };
  }, [running]);

  const handleToggleRunning = () => {
    if (running) {
      if (startTimeRef.current !== null) {
        const next = baseElapsedRef.current + (Date.now() - startTimeRef.current);
        baseElapsedRef.current = next;
        startTimeRef.current = null;
        setElapsedMs(next);
      }
      setRunning(false);
    } else {
      unlockAudioContext();
      setRunning(true);
    }
  };

  const handleReset = () => {
    startTimeRef.current = null;
    baseElapsedRef.current = 0;
    setRunning(false);
    setElapsedMs(0);
  };

  const repCount = Math.floor(elapsedMs / cycleMs) + 1;
  const inCycleMs = elapsedMs % cycleMs;
  const lowerMs = cfg.lower * 1000;
  const pauseMs = cfg.pause * 1000;

  let phase: 'lower' | 'pause' | 'lift' = 'lower';
  let phasePct = 0;
  let phaseRemainingSec = cfg.lower;

  if (inCycleMs < lowerMs) {
    phase = 'lower';
    phasePct = (inCycleMs / lowerMs) * 100;
    phaseRemainingSec = (lowerMs - inCycleMs) / 1000;
  } else if (inCycleMs < lowerMs + pauseMs) {
    phase = 'pause';
    phasePct = ((inCycleMs - lowerMs) / pauseMs) * 100;
    phaseRemainingSec = (lowerMs + pauseMs - inCycleMs) / 1000;
  } else {
    phase = 'lift';
    const liftMs = cfg.lift * 1000;
    phasePct = ((inCycleMs - lowerMs - pauseMs) / liftMs) * 100;
    phaseRemainingSec = (cycleMs - inCycleMs) / 1000;
  }

  useEffect(() => {
    if (!running) {
      lastPhaseRef.current = phase;
      return;
    }
    if (lastPhaseRef.current !== phase) {
      lastPhaseRef.current = phase;
      triggerSubtleHaptic(phase === 'lift' ? 22 : 10);
      if (soundEnabled) {
        playTempoTick(phase === 'lift');
      }
    }
  }, [phase, running, soundEnabled]);

  const phaseStyle =
    phase === 'lower'
      ? { bar: 'bg-amber-400', text: 'text-amber-300', label: 'LOWER (Eccentric)' }
      : phase === 'pause'
        ? { bar: 'bg-sky-400', text: 'text-sky-300', label: 'PAUSE (Stretch)' }
        : { bar: 'bg-emerald-400', text: 'text-emerald-300', label: 'LIFT (Drive)' };

  return (
    <div className="mt-2 rounded-2xl border border-amber-500/35 bg-[#0B0E14] p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {(Object.keys(CADENCES) as CadenceKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setCadence(key);
                startTimeRef.current = running ? Date.now() : null;
                baseElapsedRef.current = 0;
                setElapsedMs(0);
              }}
              className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold ${
                cadence === key
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-[#141923] text-slate-400'
              }`}
            >
              {CADENCES[key].label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close tempo pacer"
          className="text-slate-400 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2.5 flex items-center justify-between">
        <div>
          <div className={`text-xs font-bold ${phaseStyle.text}`}>{phaseStyle.label}</div>
          <div className="text-[11px] text-slate-400 tabular-nums">
            Rep {running || elapsedMs > 0 ? repCount : 1} •{' '}
            {phaseRemainingSec.toFixed(1)}s
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleRunning}
            className={`flex h-8 items-center gap-1 rounded-xl px-3 text-xs font-bold ${
              running
                ? 'border border-amber-400/50 bg-amber-500/20 text-amber-200'
                : 'bg-emerald-500 text-slate-950'
            }`}
          >
            {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {running ? 'Pause' : 'Start'}
          </button>
          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset tempo pacer"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-[#141923] text-slate-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full transition-all duration-100 ${phaseStyle.bar}`}
          style={{ width: `${Math.min(100, Math.max(4, phasePct))}%` }}
        />
      </div>
    </div>
  );
}
