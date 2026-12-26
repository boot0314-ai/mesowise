import { Check, Mic, MicOff, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ParsedVoiceCommand, parseVoiceSetCommand } from '../engine/coachingSuite';
import { WeightUnit } from '../types/models';

interface VoiceLogBarProps {
  activeExerciseName: string;
  unit: WeightUnit;
  fallbackWeight: number | null;
  onApplyCommand: (cmd: ParsedVoiceCommand) => void;
  onClose?: () => void;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceLogBar({
  activeExerciseName,
  unit,
  fallbackWeight,
  onApplyCommand,
  onClose,
}: VoiceLogBarProps) {
  const [transcript, setTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const speechSupported = useMemo(() => getSpeechRecognitionCtor() !== null, []);

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const parsed = useMemo(
    () => parseVoiceSetCommand(transcript, unit, fallbackWeight),
    [transcript, unit, fallbackWeight]
  );

  const toggleListen = () => {
    if (listening) {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechError('Voice mic not supported in this browser — type your command below.');
      return;
    }

    try {
      setSpeechError(null);
      const rec = new Ctor();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (ev) => {
        const parts: string[] = [];
        for (let i = 0; i < ev.results.length; i++) {
          const seg = (ev.results[i][0]?.transcript ?? '').trim();
          if (seg) parts.push(seg);
        }
        setTranscript(parts.join(' '));
      };
      rec.onerror = () => {
        setListening(false);
        setSpeechError('Mic permission denied or unavailable — type a command below.');
      };
      rec.onend = () => {
        setListening(false);
      };
      recRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      setSpeechError('Could not start microphone — type a command below.');
    }
  };

  const handleConfirm = () => {
    if (!parsed.ok) return;
    onApplyCommand(parsed);
    setTranscript('');
  };

  return (
    <div className="rounded-2xl border border-emerald-500/40 bg-[#0B0E14] p-3 text-xs space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-emerald-300">
          <Mic className="h-3.5 w-3.5" />
          <span className="truncate">Voice Log • {activeExerciseName}</span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice logger"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-800/80 text-slate-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={toggleListen}
          aria-label={listening ? 'Stop voice listening' : 'Start voice listening'}
          className={`flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${
            listening
              ? 'border-rose-500 bg-rose-500/20 text-rose-200 animate-pulse'
              : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          {listening ? 'Listening...' : speechSupported ? 'Speak' : 'Mic'}
        </button>

        <input
          type="text"
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && parsed.ok) {
              handleConfirm();
            }
          }}
          aria-label="Voice log transcript or command"
          placeholder={`e.g. "185 for 10 at 2 RIR" or "rest 90"`}
          className="h-11 min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#141923] px-3 text-xs text-white placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
        />
      </div>

      {speechError && <p className="text-[11px] text-amber-300">{speechError}</p>}

      {transcript.trim().length > 0 && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 ${
            parsed.ok
              ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-200'
              : 'border-slate-800 bg-[#141923] text-slate-400'
          }`}
        >
          <span className="truncate font-semibold">{parsed.summary}</span>
          {parsed.ok && (
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950"
            >
              <Check className="h-4 w-4" />
              Apply
            </button>
          )}
        </div>
      )}
    </div>
  );
}
