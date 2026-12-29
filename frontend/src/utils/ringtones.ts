export interface BuiltInRingtone {
  id: string;
  name: string;
  description: string;
  notes: [freq: number, delay: number, dur: number, peak: number, wave?: OscillatorType][];
}

export const BUILT_IN_RINGTONES: BuiltInRingtone[] = [
  {
    id: 'classic_chime',
    name: 'Classic Chime',
    description: 'Bright two-burst melodic bell',
    notes: [
      [783.99, 0.0, 0.22, 0.32, 'triangle'],
      [1046.5, 0.14, 0.25, 0.34, 'triangle'],
      [1318.51, 0.28, 0.32, 0.32, 'triangle'],
      [783.99, 0.62, 0.22, 0.32, 'triangle'],
      [1046.5, 0.76, 0.25, 0.34, 'triangle'],
      [1567.98, 0.9, 0.42, 0.32, 'triangle'],
    ],
  },
  {
    id: 'soft_bell',
    name: 'Soft Bell',
    description: 'Warm gentle ping',
    notes: [
      [880.0, 0.0, 0.55, 0.28, 'sine'],
      [1760.0, 0.0, 0.35, 0.1, 'sine'],
      [1174.66, 0.35, 0.65, 0.25, 'sine'],
    ],
  },
  {
    id: 'crystal_drop',
    name: 'Crystal Drop',
    description: 'Sparkling high arpeggio',
    notes: [
      [1318.51, 0.0, 0.18, 0.25, 'sine'],
      [1567.98, 0.1, 0.18, 0.25, 'sine'],
      [1975.53, 0.2, 0.22, 0.26, 'sine'],
      [2637.02, 0.32, 0.42, 0.22, 'sine'],
    ],
  },
  {
    id: 'digital_pop',
    name: 'Digital Pop',
    description: 'Crisp modern tri-tone alert',
    notes: [
      [587.33, 0.0, 0.11, 0.28, 'square'],
      [880.0, 0.12, 0.11, 0.26, 'square'],
      [1174.66, 0.24, 0.24, 0.26, 'triangle'],
    ],
  },
  {
    id: 'sunrise_chord',
    name: 'Sunrise Chord',
    description: 'Uplifting major chord sweep',
    notes: [
      [523.25, 0.0, 0.65, 0.22, 'triangle'],
      [659.25, 0.09, 0.6, 0.22, 'triangle'],
      [783.99, 0.18, 0.55, 0.24, 'triangle'],
      [1046.5, 0.28, 0.65, 0.26, 'sine'],
    ],
  },
  {
    id: 'office_ding',
    name: 'Office Ding',
    description: 'Clean reception desk bell',
    notes: [
      [1396.91, 0.0, 0.55, 0.32, 'sine'],
      [2793.83, 0.0, 0.25, 0.14, 'sine'],
      [1396.91, 0.38, 0.7, 0.24, 'sine'],
    ],
  },
  {
    id: 'marimba_tap',
    name: 'Marimba Tap',
    description: 'Warm wooden rhythmic melody',
    notes: [
      [523.25, 0.0, 0.14, 0.35, 'triangle'],
      [659.25, 0.13, 0.14, 0.35, 'triangle'],
      [587.33, 0.26, 0.14, 0.32, 'triangle'],
      [783.99, 0.39, 0.28, 0.36, 'triangle'],
      [1046.5, 0.56, 0.34, 0.3, 'triangle'],
    ],
  },
  {
    id: 'gentle_pulse',
    name: 'Gentle Pulse',
    description: 'Calm repeating double chime',
    notes: [
      [698.46, 0.0, 0.22, 0.25, 'sine'],
      [698.46, 0.26, 0.22, 0.25, 'sine'],
      [932.33, 0.6, 0.35, 0.28, 'sine'],
      [932.33, 0.92, 0.45, 0.22, 'sine'],
    ],
  },
  {
    id: 'arcade_spark',
    name: 'Arcade Spark',
    description: 'Energetic rising notification',
    notes: [
      [523.25, 0.0, 0.09, 0.24, 'sawtooth'],
      [659.25, 0.08, 0.09, 0.22, 'sawtooth'],
      [783.99, 0.16, 0.09, 0.22, 'sawtooth'],
      [1046.5, 0.24, 0.28, 0.24, 'triangle'],
    ],
  },
  {
    id: 'zen_gong',
    name: 'Zen Gong',
    description: 'Deep soothing singing tone',
    notes: [
      [392.0, 0.0, 1.1, 0.28, 'sine'],
      [587.33, 0.05, 0.95, 0.14, 'sine'],
      [783.99, 0.12, 0.85, 0.1, 'sine'],
    ],
  },
];

const RINGTONE_KEY_PREFIX = 'avl_ringtone_';
const CUSTOM_DATA_PREFIX = 'avl_custom_ringtone_data_';
const CUSTOM_NAME_PREFIX = 'avl_custom_ringtone_name_';

export function getSavedRingtoneId(uid?: string | null): string {
  const k = `${RINGTONE_KEY_PREFIX}${uid || 'default'}`;
  return localStorage.getItem(k) || localStorage.getItem(`${RINGTONE_KEY_PREFIX}default`) || 'classic_chime';
}

export function setSavedRingtoneId(uid: string | undefined | null, id: string): void {
  localStorage.setItem(`${RINGTONE_KEY_PREFIX}${uid || 'default'}`, id);
  localStorage.setItem(`${RINGTONE_KEY_PREFIX}default`, id);
}

export function getSavedCustomRingtone(uid?: string | null): { name: string | null; dataUrl: string | null } {
  const id = uid || 'default';
  return {
    name: localStorage.getItem(`${CUSTOM_NAME_PREFIX}${id}`) || localStorage.getItem(`${CUSTOM_NAME_PREFIX}default`),
    dataUrl: localStorage.getItem(`${CUSTOM_DATA_PREFIX}${id}`) || localStorage.getItem(`${CUSTOM_DATA_PREFIX}default`),
  };
}

export function setSavedCustomRingtone(
  uid: string | undefined | null,
  name: string | null,
  dataUrl: string | null
): void {
  const id = uid || 'default';
  if (name && dataUrl) {
    try {
      localStorage.setItem(`${CUSTOM_NAME_PREFIX}${id}`, name);
      localStorage.setItem(`${CUSTOM_DATA_PREFIX}${id}`, dataUrl);
      localStorage.setItem(`${CUSTOM_NAME_PREFIX}default`, name);
      localStorage.setItem(`${CUSTOM_DATA_PREFIX}default`, dataUrl);
    } catch {
      // Ignore quota exceeded; backend copy still serves after sync.
    }
  } else {
    localStorage.removeItem(`${CUSTOM_NAME_PREFIX}${id}`);
    localStorage.removeItem(`${CUSTOM_DATA_PREFIX}${id}`);
    localStorage.removeItem(`${CUSTOM_NAME_PREFIX}default`);
    localStorage.removeItem(`${CUSTOM_DATA_PREFIX}default`);
  }
}

export async function playRingtoneById(
  ctx: AudioContext | null,
  ringtoneId?: string,
  customDataUrl?: string | null
): Promise<boolean> {
  const chosenId = ringtoneId || getSavedRingtoneId();
  if (chosenId === 'custom') {
    const src = customDataUrl || getSavedCustomRingtone().dataUrl;
    if (src) {
      try {
        const audio = new Audio(src);
        audio.volume = 0.85;
        await audio.play();
        return true;
      } catch {
        // Fallback to classic chime if blocked
      }
    }
  }

  const preset = BUILT_IN_RINGTONES.find((r) => r.id === chosenId) || BUILT_IN_RINGTONES[0];
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') await ctx.resume();
    if (ctx.state !== 'running') return false;
    const now = ctx.currentTime + 0.02;
    for (const [freq, delay, dur, peak, wave = 'triangle'] of preset.notes) {
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      const overtoneGain = ctx.createGain();

      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + delay);

      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, now + delay);
      overtoneGain.gain.setValueAtTime(wave === 'sine' ? 0.08 : 0.14, now + delay);

      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(peak, now + delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);

      osc.connect(gain);
      overtone.connect(overtoneGain);
      overtoneGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + delay);
      overtone.start(now + delay);
      osc.stop(now + delay + dur + 0.05);
      overtone.stop(now + delay + dur + 0.05);
    }
    return true;
  } catch {
    return false;
  }
}
