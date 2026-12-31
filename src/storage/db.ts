import { ALL_JOINTS, ALL_MUSCLES, createDefaultProfile } from '../data/constants';
import {
  AppState,
  Mesocycle,
  MesoTemplate,
  MuscleGroup,
  PartnerSnapshot,
  TemplateDay,
} from '../types/models';

const DB_NAME = 'mesowise-db';
const DB_VERSION = 1;
const STORE_NAME = 'app_state';
const STATE_KEY = 'primary';
const LS_FALLBACK_KEY = 'mesowise_app_state_v1';

export function createInitialAppState(): AppState {
  return {
    profile: createDefaultProfile(),
    customExercises: [],
    mesocycles: [],
    activeMesoId: null,
    painHistory: [],
    exerciseNotes: {},
    bodyweightLog: [],
    physiqueLog: [],
    dailyRecoveryLog: [],
    dailySorenessLog: [],
    velocityLogs: [],
    dailyNutritionLog: [],
    progressPhotos: [],
    partnerSnapshots: [],
    savedTemplates: [],
    customGymPresets: [],
  };
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function readFromLocalStorage(): AppState | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppState;
    return validateAppState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeToLocalStorage(state: AppState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(state));
  } catch {
    // QuotaExceededError (e.g. multiple base64 progress photos): mirror core workout state without photos
    try {
      const slim: AppState = { ...state, progressPhotos: [] };
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(slim));
    } catch {
      // Ignore private browsing / hard quota errors
    }
  }
}

/**
 * Validates imported or persisted AppState shape safely.
 */
export function validateAppState(candidate: unknown): candidate is AppState {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;
  if (!obj.profile || typeof obj.profile !== 'object') return false;
  const prof = obj.profile as Record<string, unknown>;
  if (prof.unit !== 'lb' && prof.unit !== 'kg') return false;
  if (typeof prof.joints !== 'object' || prof.joints === null) return false;
  if (!Array.isArray(prof.equipment)) return false;
  if (!Array.isArray(obj.mesocycles)) return false;
  if (!Array.isArray(obj.customExercises)) return false;
  if (!Array.isArray(obj.painHistory)) return false;
  return true;
}

function normalizeAppState(state: AppState): AppState {
  const defaults = createDefaultProfile();
  const rawJoints = state.profile.joints ?? ({} as AppState['profile']['joints']);
  const normalizedJoints = { ...defaults.joints };
  for (const j of ALL_JOINTS) {
    if (rawJoints[j]) {
      normalizedJoints[j] = {
        ...defaults.joints[j],
        ...rawJoints[j],
      };
    }
  }
  const normalizedProfile = {
    ...defaults,
    ...state.profile,
    equipment:
      Array.isArray(state.profile.equipment) && state.profile.equipment.length > 0
        ? state.profile.equipment
        : defaults.equipment,
    joints: normalizedJoints,
    deloadConfig: {
      ...defaults.deloadConfig,
      ...(state.profile.deloadConfig ?? {}),
    },
  };
  return {
    ...state,
    profile: normalizedProfile,
    exerciseNotes: state.exerciseNotes ?? {},
    bodyweightLog: Array.isArray(state.bodyweightLog) ? state.bodyweightLog : [],
    physiqueLog: Array.isArray(state.physiqueLog) ? state.physiqueLog : [],
    dailyRecoveryLog: Array.isArray(state.dailyRecoveryLog) ? state.dailyRecoveryLog : [],
    dailySorenessLog: Array.isArray(state.dailySorenessLog) ? state.dailySorenessLog : [],
    velocityLogs: Array.isArray(state.velocityLogs) ? state.velocityLogs : [],
    dailyNutritionLog: Array.isArray(state.dailyNutritionLog) ? state.dailyNutritionLog : [],
    progressPhotos: Array.isArray(state.progressPhotos) ? state.progressPhotos : [],
    partnerSnapshots: Array.isArray(state.partnerSnapshots) ? state.partnerSnapshots : [],
    savedTemplates: Array.isArray(state.savedTemplates) ? state.savedTemplates : [],
    customGymPresets: Array.isArray(state.customGymPresets) ? state.customGymPresets : [],
  };
}

/**
 * Loads AppState from IndexedDB with automatic localStorage fallback.
 */
export async function loadAppState(): Promise<AppState> {
  if (hasIndexedDb()) {
    try {
      const db = await openDb();
      const result = await new Promise<AppState | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(STATE_KEY);
        req.onsuccess = () => resolve((req.result as AppState | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (result && validateAppState(result)) {
        return normalizeAppState(result);
      }
    } catch {
      // Fall through to localStorage
    }
  }

  const fallback = readFromLocalStorage();
  return fallback ? normalizeAppState(fallback) : createInitialAppState();
}

let pendingSaveChain: Promise<void> = Promise.resolve();

/**
 * Saves AppState to IndexedDB (serialized to prevent out-of-order writes) and mirrors to localStorage fallback.
 */
export function saveAppState(state: AppState): Promise<void> {
  writeToLocalStorage(state);
  if (!hasIndexedDb()) return Promise.resolve();

  const task = async () => {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(state, STATE_KEY);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
      db.close();
    } catch {
      // localStorage mirror already written
    }
  };
  pendingSaveChain = pendingSaveChain.then(task, task);
  return pendingSaveChain;
}

export function exportStateJson(state: AppState): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      app: 'MesoWise',
      version: 1,
      data: state,
    },
    null,
    2
  );
}

export function importStateJson(json: string): AppState {
  const parsed = JSON.parse(json) as { data?: unknown } | unknown;
  const candidate =
    parsed && typeof parsed === 'object' && 'data' in parsed
      ? (parsed as { data: unknown }).data
      : parsed;

  if (!validateAppState(candidate)) {
    throw new Error('Invalid MesoWise backup JSON format.');
  }
  return normalizeAppState(candidate);
}

const SHARE_PREFIX = 'MESOWISE_SPLIT:';

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Extracts a clean, privacy-safe shareable split code from a mesocycle
 * (days, exercise IDs, starting sets, priorities, superset groups — ZERO personal weights, notes, or injuries).
 */
export function exportMesoToShareCode(meso: Mesocycle): string {
  const latestByDay = new Map<number, Mesocycle['sessions'][number]>();
  for (const sess of meso.sessions) {
    if (sess.isDeload) continue;
    if (
      sess.isRecoverySession &&
      (!sess.preAdapterExercises || sess.preAdapterExercises.length === 0)
    ) {
      continue;
    }
    const canonicalDay = sess.rescheduledFromDayIndex ?? sess.dayIndex;
    const prev = latestByDay.get(canonicalDay);
    const shouldReplace =
      !prev ||
      sess.weekNumber > prev.weekNumber ||
      (sess.weekNumber === prev.weekNumber &&
        ((prev.status === 'skipped' && sess.status !== 'skipped') ||
          (sess.rescheduledFromDayIndex !== undefined &&
            prev.rescheduledFromDayIndex === undefined &&
            sess.status !== 'skipped')));
    if (shouldReplace) {
      latestByDay.set(canonicalDay, sess);
    }
  }
  const sourceSessions =
    latestByDay.size > 0
      ? Array.from(latestByDay.entries())
          .sort(([dayA], [dayB]) => dayA - dayB)
          .map(([, s]) => s)
      : meso.sessions.filter((s) => s.weekNumber === meso.currentWeek);

  const days: TemplateDay[] = sourceSessions.map((sess) => {
    const rawBase =
      sess.preAdapterExercises && sess.preAdapterExercises.length > 0
        ? sess.preAdapterExercises
        : sess.exercises;
    const nonBonus = rawBase.filter((e) => !e.isOneOffBonus);
    const baseExercises = nonBonus.length > 0 ? nonBonus : rawBase;
    return {
      dayName: sess.dayName
        .replace(/^Rescheduled:\s*/i, '')
        .replace(/\s*\(Deload\)$/, ''),
      focusSummary: `${baseExercises.length} exercises`,
      slots: baseExercises.map((ex) => ({
        exerciseId: ex.exerciseId,
        muscle: ex.muscle,
        sets: Math.max(1, Math.min(5, ex.startNumSets || ex.numSets)),
        progressionType: ex.progressionType,
        repRange: { min: ex.targetMinReps, max: ex.targetMaxReps },
        ...(ex.supersetGroup ? { supersetGroup: ex.supersetGroup } : {}),
      })),
    };
  });

  const cleanTemplate: MesoTemplate = {
    id: `shared-${Date.now()}`,
    name: meso.name.replace(/\s*[—-]\s*Block\s+\d+$/i, '').trim() || 'Shared MesoWise Split',
    subtitle: `Shared ${days.length}-day hypertrophy split`,
    daysPerWeek: days.length,
    recommendedWeeks: meso.totalWeeks,
    olderLifterFriendly: true,
    description: 'Imported shareable split (auto-adapted to your joint profile & gym gear).',
    defaultPriorities: { ...meso.musclePriorities },
    days,
  };

  const payload = JSON.stringify({
    app: 'MesoWiseTemplate',
    version: 1,
    template: cleanTemplate,
  });

  return `${SHARE_PREFIX}${utf8ToBase64(payload)}`;
}

/**
 * Parses either a `MESOWISE_SPLIT:<base64>` code or raw template JSON into a validated MesoTemplate.
 */
export function parseTemplateFromShareCode(rawInput: string): MesoTemplate {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Paste a MesoWise split code first.');
  }

  let jsonText = trimmed;
  if (trimmed.startsWith(SHARE_PREFIX)) {
    const encoded = trimmed.slice(SHARE_PREFIX.length).replace(/\s+/g, '');
    try {
      jsonText = base64ToUtf8(encoded);
    } catch {
      throw new Error('Could not decode split code. Make sure the full code was copied.');
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid split code format.');
  }

  const candidate =
    parsed && typeof parsed === 'object' && 'template' in parsed
      ? (parsed as { template: unknown }).template
      : parsed;

  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Split payload is missing template data.');
  }

  const tpl = candidate as Partial<MesoTemplate>;
  if (typeof tpl.name !== 'string' || !Array.isArray(tpl.days) || tpl.days.length === 0) {
    throw new Error('Split template must include a name and at least one training day.');
  }

  const validMuscles = new Set<string>(ALL_MUSCLES);
  const validDays: TemplateDay[] = tpl.days
    .filter(
      (d): d is TemplateDay =>
        Boolean(d) &&
        typeof d.dayName === 'string' &&
        Array.isArray(d.slots) &&
        d.slots.length > 0 &&
        d.slots.every(
          (s) =>
            Boolean(s) &&
            typeof s.exerciseId === 'string' &&
            s.exerciseId.trim().length > 0 &&
            typeof s.muscle === 'string' &&
            validMuscles.has(s.muscle) &&
            typeof s.sets === 'number' &&
            Number.isFinite(s.sets)
        )
    )
    .map((d) => ({
      ...d,
      slots: d.slots.map((s) => ({
        ...s,
        muscle: s.muscle as MuscleGroup,
        sets: Math.max(1, Math.min(6, Math.round(s.sets))),
      })),
    }));

  if (validDays.length === 0) {
    throw new Error('Split template has no valid training days with exercises.');
  }

  return {
    id: `imported-${Date.now()}`,
    name: tpl.name.trim() || 'Imported Split',
    subtitle: tpl.subtitle || `Imported ${validDays.length}-day split`,
    daysPerWeek: validDays.length,
    recommendedWeeks:
      typeof tpl.recommendedWeeks === 'number'
        ? Math.max(4, Math.min(8, Math.round(tpl.recommendedWeeks)))
        : 5,
    olderLifterFriendly: tpl.olderLifterFriendly ?? true,
    description:
      tpl.description || 'Imported split adapted automatically to your joints and equipment.',
    defaultPriorities: tpl.defaultPriorities ?? {},
    days: validDays,
  };
}

const PARTNER_PREFIX = 'MESOWISE_PARTNER:';

/**
 * Encodes a privacy-safe accountability partner / trainer snapshot code.
 */
export function exportPartnerSnapshotCode(snapshot: PartnerSnapshot): string {
  const payload = JSON.stringify({
    app: 'MesoWisePartner',
    version: 1,
    snapshot,
  });
  return `${PARTNER_PREFIX}${utf8ToBase64(payload)}`;
}

/**
 * Parses a `MESOWISE_PARTNER:<base64>` snapshot code for the Accountability Circle leaderboard.
 */
export function parsePartnerSnapshotCode(rawInput: string): PartnerSnapshot {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Paste a MESOWISE_PARTNER code first.');
  }
  let jsonText = trimmed;
  if (trimmed.startsWith(PARTNER_PREFIX)) {
    const encoded = trimmed.slice(PARTNER_PREFIX.length).replace(/\s+/g, '');
    try {
      jsonText = base64ToUtf8(encoded);
    } catch {
      throw new Error('Could not decode partner snapshot code.');
    }
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid partner snapshot format.');
  }
  const candidate =
    parsed && typeof parsed === 'object' && 'snapshot' in parsed
      ? (parsed as { snapshot: unknown }).snapshot
      : parsed;
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Missing partner snapshot payload.');
  }
  const s = candidate as Partial<PartnerSnapshot>;
  if (typeof s.displayName !== 'string' || !s.displayName.trim()) {
    throw new Error('Partner snapshot must include a display name.');
  }
  return {
    id: typeof s.id === 'string' && s.id ? s.id : `partner-${Date.now()}`,
    displayName: s.displayName.trim().slice(0, 40),
    exportedAt: typeof s.exportedAt === 'string' ? s.exportedAt : new Date().toISOString(),
    guiltFreeStreakDays: Math.max(0, Math.round(Number(s.guiltFreeStreakDays) || 0)),
    adherencePct: Math.max(0, Math.min(100, Math.round(Number(s.adherencePct) || 0))),
    workoutsLast30d: Math.max(0, Math.round(Number(s.workoutsLast30d) || 0)),
    avgStimulusPct: Math.max(0, Math.min(100, Math.round(Number(s.avgStimulusPct) || 0))),
    topGainLabel: typeof s.topGainLabel === 'string' ? s.topGainLabel : 'Steady progression',
    activeMesoName: typeof s.activeMesoName === 'string' ? s.activeMesoName : 'Hypertrophy Block',
  };
}

/**
 * Permanently deletes all local MesoWise data (IndexedDB, localStorage, and SW caches).
 */
export async function wipeAllLocalData(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LS_FALLBACK_KEY);
    }
  } catch {
    // ignore
  }
  try {
    if (hasIndexedDb()) {
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase(DB_NAME);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
    }
  } catch {
    // ignore
  }
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith('mesowise-')).map((k) => caches.delete(k))
      );
    }
  } catch {
    // ignore
  }
}
