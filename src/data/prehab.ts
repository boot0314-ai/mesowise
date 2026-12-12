import { JointRegion } from '../types/models';

export interface PrehabDrill {
  name: string;
  prescription: string;
  mechanism: string;
}

export interface JointPrehabProtocol {
  joint: JointRegion;
  title: string;
  durationMin: number;
  summary: string;
  drills: PrehabDrill[];
}

/**
 * Evidence-based 2-3 minute pre-session joint warm-up & isometric analgesia protocols
 * grounded in sports physical therapy (Silbernagel, Rio isometric analgesia, McGill Big 3).
 */
export const JOINT_PREHAB_PROTOCOLS: Record<JointRegion, JointPrehabProtocol> = {
  shoulder: {
    joint: 'shoulder',
    title: 'Rotator Cuff & Scapular Primer',
    durationMin: 3,
    summary: 'Activates infraspinatus/serratus to center the humeral head before pressing or pulling.',
    drills: [
      {
        name: 'Band / Cable External Rotation (Elbows at Ribs)',
        prescription: '2 × 12–15 light, 3s eccentric',
        mechanism: 'Co-contracts posterior cuff to maximize subacromial space.',
      },
      {
        name: 'Wall Slides / Scapular Upward Rotation',
        prescription: '1 × 10 slow controlled reps',
        mechanism: 'Primes serratus anterior so the shoulder blade clears overhead motion.',
      },
    ],
  },
  lower_back: {
    joint: 'lower_back',
    title: 'Spine-Neutral Bracing (McGill Primer)',
    durationMin: 3,
    summary: 'Creates 360° trunk stiffness without fatiguing spinal erectors before leg or row sessions.',
    drills: [
      {
        name: 'Cat-Camel Mobility + Bird Dog Holds',
        prescription: '6 gentle cycles + 2 × 5s holds/side',
        mechanism: 'Reduces disc viscosity friction and primes multifidus stabilization.',
      },
      {
        name: 'Short-Lever Side Plank',
        prescription: '2 × 15–20s per side',
        mechanism: 'Builds lateral lumbar stability with near-zero compressive load.',
      },
    ],
  },
  knee: {
    joint: 'knee',
    title: 'Patellar Tendon Isometric Analgesia',
    durationMin: 3,
    summary: 'Heavy-ish mid-range quad isometrics reduce patellar tendon pain signaling before leg training.',
    drills: [
      {
        name: 'Seated Leg Extension 60° Isometric Hold (or Spanish Squat)',
        prescription: '3 × 30s hold @ moderate tension (30s rest)',
        mechanism: 'Rio et al. tendon analgesia protocol: calms nociceptors & stiffens collagen safely.',
      },
      {
        name: 'Light Seated Leg Curl Warm-Up',
        prescription: '2 × 15 smooth reps',
        mechanism: 'Pumps synovial fluid and warms posterior knee capsule before flexion.',
      },
    ],
  },
  elbow: {
    joint: 'elbow',
    title: 'Forearm Tendon Prep (Golfer / Tennis Elbow)',
    durationMin: 2,
    summary: 'Slow wrist/pronation loading warms medial & lateral epicondyle tendons before curls or rows.',
    drills: [
      {
        name: 'Slow Dumbbell Wrist Flexion / Extension Eccentrics',
        prescription: '2 × 12 light, 3–4s lowering phase',
        mechanism: 'Stimulates tendon alignment & reduces grip-induced epicondyle shear.',
      },
      {
        name: 'Light Rope Pushdown Blood-Flow Primer',
        prescription: '1 × 20 pain-free reps',
        mechanism: 'Increases local synovial warmth prior to heavy pressing or pulling.',
      },
    ],
  },
  wrist: {
    joint: 'wrist',
    title: 'Carpal Neutral-Grip Mobility',
    durationMin: 2,
    summary: 'Preps wrist flexors and reinforces neutral stacked knuckles under load.',
    drills: [
      {
        name: 'Controlled Wrist Circles & Tabletop Rocking',
        prescription: '10 slow circles each way + 8 gentle rocks',
        mechanism: 'Lubricates radiocarpal joint before pressing or dumbbell work.',
      },
      {
        name: 'Neutral-Grip Cue Check',
        prescription: 'Use neutral handles / wrist wraps on heavy presses',
        mechanism: 'Prevents hyperextension shear across carpal ligaments.',
      },
    ],
  },
  hip: {
    joint: 'hip',
    title: 'Hip Capsule & Glute Medius Primer',
    durationMin: 3,
    summary: 'Opens hip rotation and recruits glute medius to prevent knee valgus or hip impingement.',
    drills: [
      {
        name: '90/90 Controlled Hip Switches',
        prescription: '6 slow reps/side without forcing pinch',
        mechanism: 'Restores active internal/external rotation before leg presses.',
      },
      {
        name: 'Glute Bridge Isometric Squeeze',
        prescription: '2 × 10 reps (2s pause at top)',
        mechanism: 'Recruits glutes to share load with lower back and hip flexors.',
      },
    ],
  },
  neck: {
    joint: 'neck',
    title: 'Cervical Decompression & Deep Flexor Cue',
    durationMin: 2,
    summary: 'Prevents upper-trap shrugging and cervical extension strain during rows and presses.',
    drills: [
      {
        name: 'Gentle Chin Tucks Against Bench Pad',
        prescription: '2 × 8 holds (5s each)',
        mechanism: 'Activates deep cervical flexors and keeps neutral neck alignment.',
      },
    ],
  },
  ankle: {
    joint: 'ankle',
    title: 'Achilles & Dorsiflexion Warm-Up',
    durationMin: 2,
    summary: 'Prepares Achilles tendon for deep knee-over-toe or calf-stretch loading.',
    drills: [
      {
        name: 'Knee-to-Wall Dorsiflexion Rocks + Isometric Calf Hold',
        prescription: '10 rocks/side + 2 × 25s mid-range calf hold',
        mechanism: 'Warms Achilles collagen fibers and prevents bottom-position strain.',
      },
    ],
  },
};
