import {
  Camera,
  CheckCircle2,
  Download,
  Grid,
  SkipBack,
  SkipForward,
  Square,
  SwitchCamera,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import { assessAnthropometryFit } from '../engine/biomechanicsLab';
import {
  AnthropometryProfile,
  ExerciseDefinition,
  SafetyAssessment,
} from '../types/models';

interface FormCheckModalProps {
  exercise: ExerciseDefinition;
  safety: SafetyAssessment;
  anthropometry?: AnthropometryProfile;
  onClose: () => void;
}

export function FormCheckModal({
  exercise,
  safety,
  anthropometry,
  onClose,
}: FormCheckModalProps) {
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [recording, setRecording] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [clipExt, setClipExt] = useState<string>('webm');
  const [playbackRate, setPlaybackRate] = useState<0.25 | 0.5 | 1>(0.5);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [checkedCues, setCheckedCues] = useState<Record<number, boolean>>({});

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const reviewVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const clipUrlRef = useRef<string | null>(null);
  const mountedRef = useRef<boolean>(true);
  const cameraReqIdRef = useRef<number>(0);

  const anthro = assessAnthropometryFit(exercise, anthropometry);
  const checklist = [
    `Eccentric Tempo: ${safety.tempoCue}`,
    `Execution: ${exercise.formNotes}`,
    ...(safety.romGuidance ? [`Pain-Free ROM: ${safety.romGuidance}`] : []),
    `Leverage Check: ${anthro.momentArmNote}`,
  ];

  const stopStream = useCallback(() => {
    cameraReqIdRef.current += 1;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) t.stop();
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    if (mountedRef.current) {
      setRecording(false);
    }
  }, []);

  useEffect(() => {
    clipUrlRef.current = clipUrl;
  }, [clipUrl]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopStream();
      if (clipUrlRef.current) {
        URL.revokeObjectURL(clipUrlRef.current);
        clipUrlRef.current = null;
      }
    };
  }, [stopStream]);

  useEffect(() => {
    if (reviewVideoRef.current) {
      reviewVideoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, clipUrl]);

  useEffect(() => {
    if (recording && liveVideoRef.current && streamRef.current) {
      if (liveVideoRef.current.srcObject !== streamRef.current) {
        liveVideoRef.current.srcObject = streamRef.current;
      }
      void liveVideoRef.current.play().catch(() => {
        // ignore autoplay interruption
      });
    }
  }, [recording]);

  const startRecording = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setCameraError('Live video recording unavailable in this browser — upload a clip from your gallery instead.');
      return;
    }
    try {
      stopStream();
      const reqId = ++cameraReqIdRef.current;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 720 }, height: { ideal: 1280 } },
        audio: false,
      });
      if (!mountedRef.current || cameraReqIdRef.current !== reqId) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      streamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play();
      }
      if (!mountedRef.current || cameraReqIdRef.current !== reqId) {
        stopStream();
        return;
      }
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        if (!mountedRef.current) return;
        const mime = recorder.mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size > 0) {
          setClipExt(mime.includes('mp4') ? 'mp4' : 'webm');
          setClipUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(blob);
          });
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      if (mountedRef.current) {
        setCameraError('Camera permission denied or unavailable. Upload a clip from your gallery to review in slow motion.');
      }
      stopStream();
    }
  };

  const handleUploadClip = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopStream();
    const extMatch = file.name.match(/\.([a-z0-9]{2,5})$/i);
    setClipExt(
      extMatch
        ? extMatch[1].toLowerCase()
        : file.type.includes('mp4')
          ? 'mp4'
          : 'webm'
    );
    const url = URL.createObjectURL(file);
    setClipUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
    e.target.value = '';
  };

  const stepFrame = (deltaSec: number) => {
    const v = reviewVideoRef.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.max(0, Math.min(v.duration || 999, v.currentTime + deltaSec));
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopStream();
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
    >
      <div className="flex max-h-[90vh] w-full max-w-[460px] flex-col rounded-t-3xl border border-[#1E2635] bg-[#141923] shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between border-b border-[#1E2635] px-5 py-4">
          <div className="pr-3">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-violet-400">
              <Video className="h-3.5 w-3.5" />
              Private On-Device Form Check
            </div>
            <h3 className="mt-0.5 text-base font-bold text-white">{exercise.name}</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label="Close form check modal"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <p className="text-[11px] text-slate-400">
            Record or load a set clip to inspect bar path, joint alignment, and depth in slow motion.
            100% local — never uploaded.
          </p>

          {/* Video Viewport with Optional Alignment Plumb & Depth Grid */}
          <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-[#0B0E14]">
            {clipUrl && !recording && (
              <video
                ref={reviewVideoRef}
                src={clipUrl}
                controls
                playsInline
                className="h-56 w-full object-contain bg-black"
              />
            )}
            <video
              ref={liveVideoRef}
              playsInline
              muted
              className={`h-56 w-full object-cover bg-black ${clipUrl && !recording ? 'hidden' : ''}`}
            />

            {showGrid && (clipUrl || recording) && (
              <div className="pointer-events-none absolute inset-0">
                <div className="absolute left-1/2 top-0 h-full w-px bg-emerald-400/50" />
                <div className="absolute left-0 top-1/2 h-px w-full bg-sky-400/45" />
                <div className="absolute left-0 top-2/3 h-px w-full border-t border-dashed border-amber-400/55" />
              </div>
            )}

            {!clipUrl && !recording && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#0B0E14]/90 p-4 text-center">
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void startRecording()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-violet-500 px-3.5 text-xs font-bold text-slate-950"
                  >
                    <Camera className="h-4 w-4" />
                    Record Clip
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-700 bg-[#141923] px-3.5 text-xs font-bold text-slate-200"
                  >
                    <Upload className="h-4 w-4 text-emerald-400" />
                    Load Video
                  </button>
                </div>
                {cameraError && <p className="text-[11px] text-amber-300">{cameraError}</p>}
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={handleUploadClip}
            />
          </div>

          {/* Controls — 44px Targets */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {recording ? (
                <button
                  type="button"
                  onClick={stopStream}
                  className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-rose-500 px-3.5 text-xs font-bold text-white"
                >
                  <Square className="h-4 w-4" />
                  Stop Recording
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))
                  }
                  className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs font-semibold text-slate-200"
                >
                  <SwitchCamera className="h-4 w-4 text-violet-400" />
                  {facingMode === 'user' ? 'Front' : 'Rear'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowGrid((g) => !g)}
                className={`inline-flex h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
                  showGrid
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-[#0B0E14] text-slate-300'
                }`}
              >
                <Grid className="h-4 w-4" />
                Grid
              </button>
              {clipUrl && !recording && (
                <>
                  <button
                    type="button"
                    onClick={() => void startRecording()}
                    className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/12 px-3 text-xs font-semibold text-violet-200"
                  >
                    <Camera className="h-4 w-4" />
                    New
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs font-semibold text-slate-200"
                  >
                    <Upload className="h-4 w-4 text-emerald-400" />
                    Load
                  </button>
                </>
              )}
            </div>

            {clipUrl && !recording && (
              <div className="flex flex-wrap items-center gap-1.5">
                {([0.25, 0.5, 1] as const).map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    className={`h-11 rounded-xl border px-3 text-xs font-bold tabular-nums ${
                      playbackRate === rate
                        ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                        : 'border-slate-700 bg-[#0B0E14] text-slate-300'
                    }`}
                  >
                    {rate}×
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => stepFrame(-0.1)}
                  aria-label="Step back 0.1 seconds"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-[#0B0E14] text-slate-200"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => stepFrame(0.1)}
                  aria-label="Step forward 0.1 seconds"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-[#0B0E14] text-slate-200"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
                <a
                  href={clipUrl}
                  download={`form-check-${exercise.id}.${clipExt}`}
                  aria-label="Save clip to device"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                >
                  <Download className="h-4 w-4" />
                </a>
              </div>
            )}
          </div>

          {/* Exercise-Specific Biomechanics Checklist */}
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5 space-y-2">
            <div className="text-xs font-bold text-white">Self-Review Form Checkpoints</div>
            {checklist.map((cue, idx) => {
              const checked = Boolean(checkedCues[idx]);
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    setCheckedCues((prev) => ({ ...prev, [idx]: !prev[idx] }))
                  }
                  className={`flex w-full items-start gap-2 rounded-xl border p-2 text-left text-[11px] transition ${
                    checked
                      ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-200'
                      : 'border-slate-800 bg-[#141923] text-slate-300'
                  }`}
                >
                  <CheckCircle2
                    className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                      checked ? 'text-emerald-400' : 'text-slate-600'
                    }`}
                  />
                  <span>{cue}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
