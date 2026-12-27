'use client';

export type NotificationToneId = 'chime' | 'bell' | 'pulse' | 'soft';

export interface ToneOption {
  id: NotificationToneId;
  label: string;
  description: string;
}

export const NOTIFICATION_TONES: ToneOption[] = [
  { id: 'chime', label: 'Gentle Chime', description: 'Two-note ascending chime' },
  { id: 'bell', label: 'Clear Bell', description: 'Crisp single bell harmonic' },
  { id: 'pulse', label: 'Double Pulse', description: 'Brief two-tap alert tone' },
  { id: 'soft', label: 'Soft Ping', description: 'Subtle low-volume ping' },
];

let sharedAudioCtx: AudioContext | null = null;
let listenersAttached = false;

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext || null;
}

export function isAudioPlaybackSupported(): boolean {
  return getAudioContextClass() !== null;
}

function getOrCreateContext(): AudioContext | null {
  const Ctx = getAudioContextClass();
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function initAudioOnUserGesture(): void {
  if (typeof window === 'undefined' || listenersAttached) return;
  listenersAttached = true;

  const cleanup = () => {
    window.removeEventListener('click', onPointerActivation);
    window.removeEventListener('touchend', onPointerActivation);
    window.removeEventListener('keydown', onKeyActivation);
  };

  const unlock = () => {
    const ctx = getOrCreateContext();
    if (!ctx) return;
    if (ctx.state === 'running') {
      cleanup();
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') cleanup();
        })
        .catch(() => {});
    }
  };

  const onPointerActivation = () => unlock();
  const onKeyActivation = (e: KeyboardEvent) => {
    // Modifier and navigation keys do not count as Web Audio user activation in Chrome.
    if (
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.key === 'Tab' ||
      e.key === 'Escape' ||
      e.key === 'Shift' ||
      e.key === 'Control' ||
      e.key === 'Alt' ||
      e.key === 'Meta'
    ) {
      return;
    }
    unlock();
  };

  window.addEventListener('click', onPointerActivation, { passive: true });
  window.addEventListener('touchend', onPointerActivation, { passive: true });
  window.addEventListener('keydown', onKeyActivation, { passive: true });
}

export interface PlayToneResult {
  played: boolean;
  reason?: 'unsupported' | 'autoplay_blocked' | 'error';
}

export async function playNotificationTone(
  tone: NotificationToneId = 'chime',
  options: { fromUserGesture?: boolean } = {}
): Promise<PlayToneResult> {
  if (!options.fromUserGesture && (!sharedAudioCtx || sharedAudioCtx.state !== 'running')) {
    return {
      played: false,
      reason: isAudioPlaybackSupported() ? 'autoplay_blocked' : 'unsupported',
    };
  }

  const ctx = getOrCreateContext();
  if (!ctx) {
    return { played: false, reason: 'unsupported' };
  }

  if (ctx.state === 'suspended') {
    if (!options.fromUserGesture) {
      return { played: false, reason: 'autoplay_blocked' };
    }
    try {
      await ctx.resume();
    } catch {
      return { played: false, reason: 'autoplay_blocked' };
    }
  }

  try {
    const now = ctx.currentTime;
    const playNote = (freqStart: number, freqEnd: number, startOffset: number, duration: number, gainPeak: number, type: OscillatorType = 'sine') => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.connect(gain);
      gain.connect(ctx.destination);

      const start = now + startOffset;
      osc.frequency.setValueAtTime(freqStart, start);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(freqEnd, start + duration);
      }

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(gainPeak, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.start(start);
      osc.stop(start + duration + 0.01);
    };

    switch (tone) {
      case 'bell':
        playNote(1046.5, 1046.5, 0, 0.28, 0.08, 'triangle');
        playNote(2093, 2093, 0, 0.16, 0.03, 'sine');
        break;
      case 'pulse':
        playNote(660, 660, 0, 0.09, 0.07, 'sine');
        playNote(784, 784, 0.12, 0.11, 0.07, 'sine');
        break;
      case 'soft':
        playNote(523.25, 587.33, 0, 0.18, 0.045, 'sine');
        break;
      case 'chime':
      default:
        playNote(587.33, 880, 0, 0.18, 0.08, 'sine');
        break;
    }

    return { played: true };
  } catch {
    return { played: false, reason: 'error' };
  }
}
