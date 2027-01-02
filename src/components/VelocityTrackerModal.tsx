import { Camera, Gauge, Hand, RotateCcw, SwitchCamera, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MuscleGroup, VelocityLogEntry } from '../types/models';

interface VelocityTrackerModalProps {
  exerciseName: string;
  exerciseId: string;
  muscle: MuscleGroup;
  onApplyObjectiveRir: (rir: number, log: VelocityLogEntry) => void;
  onClose: () => void;
}

function mapVelocityLossToRir(lossPct: number): number {
  if (lossPct < 15) return 4;
  if (lossPct < 25) return 3;
  if (lossPct < 35) return 2;
  if (lossPct < 45) return 1;
  return 0;
}

export function VelocityTrackerModal({
  exerciseName,
  exerciseId,
  muscle,
  onApplyObjectiveRir,
  onClose,
}: VelocityTrackerModalProps) {
  const [mode, setMode] = useState<'tap' | 'camera'>('tap');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Store inter-rep durations (ms) or concentric stroke speeds (higher = faster)
  const [repSpeeds, setRepSpeeds] = useState<number[]>([]);
  const lastTapMsRef = useRef<number | null>(null);

  // Camera & optical-flow refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const prevLumaRef = useRef<Uint8Array | null>(null);
  const lastCentroidYRef = useRef<number | null>(null);
  const smoothedUpVelRef = useRef<number>(0);
  const repPeakVelRef = useRef<number>(0);
  const inConcentricRef = useRef<boolean>(false);
  const lastRepDetectedMsRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);
  const cameraReqIdRef = useRef<number>(0);

  const stopCamera = useCallback(() => {
    cameraReqIdRef.current += 1;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    prevLumaRef.current = null;
    lastCentroidYRef.current = null;
    smoothedUpVelRef.current = 0;
    repPeakVelRef.current = 0;
    inConcentricRef.current = false;
    setCameraActive(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  const handleReset = () => {
    setRepSpeeds([]);
    lastTapMsRef.current = null;
    repPeakVelRef.current = 0;
    inConcentricRef.current = false;
    lastRepDetectedMsRef.current = 0;
  };

  const handleSwitchMode = (nextMode: 'tap' | 'camera') => {
    if (nextMode === mode) return;
    if (nextMode === 'tap') {
      stopCamera();
    }
    setCameraError(null);
    handleReset();
    setMode(nextMode);
  };

  const handleTapRep = () => {
    const now = performance.now();
    if (lastTapMsRef.current === null) {
      lastTapMsRef.current = now;
      // Record initial rep baseline marker (normalized once rep 2 arrives)
      setRepSpeeds([1.0]);
      return;
    }
    const dt = Math.max(250, now - lastTapMsRef.current);
    lastTapMsRef.current = now;
    // Relative speed inversely proportional to concentric rep duration
    const speed = 1000 / dt;
    setRepSpeeds((prev) => {
      if (prev.length === 1 && prev[0] === 1.0) {
        // Seed rep 1 slightly faster or equal to rep 2 baseline
        return [speed, speed];
      }
      return [...prev, speed];
    });
  };

  const startCamera = useCallback(async (facing: 'user' | 'environment') => {
    stopCamera();
    const reqId = ++cameraReqIdRef.current;
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Camera API unavailable in this browser context. Use Tap Rep Speed mode instead.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: facing,
          width: { ideal: 320 },
          height: { ideal: 240 },
        },
        audio: false,
      });
      if (!mountedRef.current || cameraReqIdRef.current !== reqId) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      if (!mountedRef.current || cameraReqIdRef.current !== reqId) {
        stopCamera();
        return;
      }
      setCameraActive(true);

      const W = 160;
      const H = 120;
      let lastFrameMs = 0;

      const processFrame = (nowMs: number) => {
        rafRef.current = requestAnimationFrame(processFrame);
        if (nowMs - lastFrameMs < 40) return; // ~25 FPS
        const dtSec = Math.max(0.02, (nowMs - lastFrameMs) / 1000);
        lastFrameMs = nowMs;

        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2) return;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        ctx.drawImage(video, 0, 0, W, H);
        const frame = ctx.getImageData(0, 0, W, H).data;
        const curLuma = new Uint8Array(W * H);

        for (let i = 0, p = 0; i < curLuma.length; i++, p += 4) {
          curLuma[i] = (frame[p] * 77 + frame[p + 1] * 150 + frame[p + 2] * 29) >> 8;
        }

        const prev = prevLumaRef.current;
        prevLumaRef.current = curLuma;
        if (!prev) return;

        // Compute vertical centroid of significant motion pixels
        let motionSumY = 0;
        let motionCount = 0;
        for (let y = 8; y < H - 8; y += 2) {
          for (let x = 8; x < W - 8; x += 2) {
            const idx = y * W + x;
            const diff = Math.abs(curLuma[idx] - prev[idx]);
            if (diff > 24) {
              motionSumY += y;
              motionCount++;
            }
          }
        }

        if (motionCount < 18) {
          smoothedUpVelRef.current *= 0.7;
          return;
        }

        const centroidY = motionSumY / motionCount;
        if (lastCentroidYRef.current !== null) {
          // Upward stroke = decreasing Y
          const dyUp = lastCentroidYRef.current - centroidY;
          const upVel = dyUp / dtSec;
          smoothedUpVelRef.current = smoothedUpVelRef.current * 0.55 + upVel * 0.45;

          const v = smoothedUpVelRef.current;
          if (v > 14) {
            inConcentricRef.current = true;
            if (v > repPeakVelRef.current) {
              repPeakVelRef.current = v;
            }
          } else if (inConcentricRef.current && v < 4) {
            const sinceLast = nowMs - lastRepDetectedMsRef.current;
            if (sinceLast >= 650 && repPeakVelRef.current > 16) {
              const capturedPeak = repPeakVelRef.current;
              lastRepDetectedMsRef.current = nowMs;
              setRepSpeeds((prevSpeeds) => [...prevSpeeds, capturedPeak]);
            }
            inConcentricRef.current = false;
            repPeakVelRef.current = 0;
          }
        }
        lastCentroidYRef.current = centroidY;
      };

      rafRef.current = requestAnimationFrame(processFrame);
    } catch {
      setCameraError(
        'Camera permission denied or unavailable. Switch to Tap Rep Speed mode to measure velocity loss without camera access.'
      );
      stopCamera();
    }
  }, [stopCamera]);

  const peakSpeed = repSpeeds.length > 0 ? Math.max(...repSpeeds) : 0;
  const lastSpeed = repSpeeds.length > 0 ? repSpeeds[repSpeeds.length - 1] : 0;
  const normalizedPcts = repSpeeds.map((s) =>
    peakSpeed > 0 ? Math.round((s / peakSpeed) * 100) : 100
  );
  const velocityLossPct =
    repSpeeds.length >= 2 && peakSpeed > 0
      ? Math.max(0, Math.min(85, Math.round((1 - lastSpeed / peakSpeed) * 100)))
      : 0;
  const objectiveRir = mapVelocityLossToRir(velocityLossPct);

  const handleApply = () => {
    stopCamera();
    const log: VelocityLogEntry = {
      id: `vel-${Date.now()}`,
      timestamp: new Date().toISOString(),
      exerciseId,
      muscle,
      mode,
      repsDetected: repSpeeds.length,
      peakVelocity: Number(peakSpeed.toFixed(2)),
      velocityLossPct,
      objectiveRir,
      repVelocities: repSpeeds.map((v) => Number(v.toFixed(2))),
    };
    onApplyObjectiveRir(objectiveRir, log);
    onClose();
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
    >
      <div className="flex max-h-[90vh] w-full max-w-[460px] flex-col rounded-t-3xl border border-[#1E2635] bg-[#141923] shadow-2xl sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[#1E2635] px-5 py-4">
          <div className="pr-3">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-400">
              <Gauge className="h-3.5 w-3.5" />
              Velocity-Loss Objective RIR
            </div>
            <h3 className="mt-0.5 text-base font-bold text-white">{exerciseName}</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close velocity tracker"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-800 bg-[#0B0E14] p-1">
            <button
              type="button"
              onClick={() => handleSwitchMode('tap')}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition ${
                mode === 'tap'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
              Tap Rep Speed
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('camera')}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition ${
                mode === 'camera'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              Live Camera (CV)
            </button>
          </div>

          {mode === 'tap' ? (
            <div className="space-y-3">
              <p className="text-[11px] text-slate-400">
                Tap at the top of each concentric rep (or have your training partner tap).
                Involuntary concentric slowdown objectively estimates true RIR and builds your
                muscle fiber-type profile.
              </p>
              <button
                type="button"
                onClick={handleTapRep}
                className="flex h-28 w-full flex-col items-center justify-center gap-1 rounded-3xl border-2 border-emerald-500/50 bg-emerald-500/15 text-emerald-200 active:scale-[0.98] transition"
              >
                <span className="text-lg font-extrabold tracking-tight text-white">
                  Tap Each Rep Peak
                </span>
                <span className="text-xs font-semibold text-emerald-300 tabular-nums">
                  {repSpeeds.length === 0
                    ? 'Tap Rep 1 to start timing'
                    : `${repSpeeds.length} rep${repSpeeds.length === 1 ? '' : 's'} logged`}
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-[11px] text-slate-400">
                Prop your phone facing the bar/limb path. On-device optical flow tracks upward
                stroke velocity (100% local, zero video uploaded).
              </p>
              <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#0B0E14]">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="h-44 w-full object-cover"
                />
                <canvas ref={canvasRef} width={160} height={120} className="hidden" />
                {!cameraActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0B0E14]/90 p-4 text-center">
                    <button
                      type="button"
                      onClick={() => void startCamera(facingMode)}
                      className="flex h-10 items-center gap-1.5 rounded-xl bg-sky-500 px-4 text-xs font-bold text-slate-950"
                    >
                      <Camera className="h-4 w-4" />
                      Start Camera Tracker
                    </button>
                    {cameraError && (
                      <p className="text-[11px] text-amber-300">{cameraError}</p>
                    )}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = facingMode === 'user' ? 'environment' : 'user';
                    setFacingMode(next);
                    if (cameraActive) void startCamera(next);
                  }}
                  className="flex h-9 items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs font-semibold text-slate-200"
                >
                  <SwitchCamera className="h-3.5 w-3.5 text-sky-400" />
                  {facingMode === 'user' ? 'Front Camera' : 'Rear Camera'}
                </button>
                {cameraActive && (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="h-9 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-bold text-rose-300"
                  >
                    Stop Camera
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Live Velocity Loss & Objective RIR Readout */}
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white">Rep Speed Decay Curve</span>
              <button
                type="button"
                onClick={handleReset}
                disabled={repSpeeds.length === 0}
                className="flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[10px] font-semibold text-slate-300 disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-slate-800 bg-[#141923] p-2">
                <div className="text-[10px] text-slate-400">Reps</div>
                <div className="text-sm font-extrabold text-white tabular-nums">
                  {repSpeeds.length}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#141923] p-2">
                <div className="text-[10px] text-slate-400">Velocity Loss</div>
                <div
                  className={`text-sm font-extrabold tabular-nums ${
                    velocityLossPct >= 35
                      ? 'text-emerald-300'
                      : velocityLossPct >= 20
                        ? 'text-sky-300'
                        : 'text-amber-300'
                  }`}
                >
                  {repSpeeds.length >= 2 ? `${velocityLossPct}%` : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#141923] p-2">
                <div className="text-[10px] text-slate-400">Objective RIR</div>
                <div className="text-sm font-extrabold text-emerald-400 tabular-nums">
                  {repSpeeds.length >= 2 ? `${objectiveRir} RIR` : '—'}
                </div>
              </div>
            </div>

            {/* Bar Chart */}
            {normalizedPcts.length > 0 ? (
              <div className="flex h-20 items-end gap-1.5 pt-2">
                {normalizedPcts.map((pct, idx) => (
                  <div
                    key={idx}
                    className="flex flex-1 flex-col items-center gap-1"
                  >
                    <div
                      style={{ height: `${Math.max(12, Math.round(pct * 0.62))}px` }}
                      className={`w-full max-w-[28px] rounded-t-md transition-all ${
                        pct <= 60
                          ? 'bg-rose-500'
                          : pct <= 75
                            ? 'bg-amber-400'
                            : 'bg-emerald-500'
                      }`}
                    />
                    <span className="text-[9px] text-slate-400 tabular-nums">
                      R{idx + 1}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-3 text-center text-[11px] text-slate-400">
                Log at least 2 reps to compute concentric slowdown &amp; Objective RIR.
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-[#1E2635] p-4">
          <button
            type="button"
            disabled={repSpeeds.length < 2}
            onClick={handleApply}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 text-xs font-bold text-slate-950 disabled:opacity-40"
          >
            Apply Objective {objectiveRir} RIR &amp; Save to Fiber Profile
          </button>
        </div>
      </div>
    </div>
  );
}
