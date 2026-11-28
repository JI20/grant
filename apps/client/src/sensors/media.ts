// Camera + mic acquisition. startMedia() must be called directly from a tap handler.
import type { MediaHandles } from './types';

let sharedCtx: AudioContext | null = null;

/** Returns the shared AudioContext (creating it if needed). Call inside a user gesture the first time. */
export function getAudioContext(): AudioContext | null {
  if (sharedCtx && sharedCtx.state !== 'closed') return sharedCtx;
  try {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    sharedCtx = new AC();
    return sharedCtx;
  } catch {
    return null;
  }
}

const VIDEO_C: MediaTrackConstraints = { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 640 } };
const AUDIO_C: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

function errText(prefix: string, e: unknown): string {
  const err = e as { name?: string; message?: string };
  return `${prefix}: ${err?.name ?? 'Error'}${err?.message ? ` (${err.message})` : ''}`;
}

/** Call DIRECTLY from a user tap handler (creates/resumes the AudioContext inside the gesture). */
export async function startMedia(opts: { camera?: boolean; mic?: boolean } = {}): Promise<MediaHandles> {
  const wantCam = opts.camera !== false;
  const wantMic = opts.mic !== false;
  const errors: string[] = [];

  // --- synchronous part: still inside the gesture ---
  let audioCtx: AudioContext | null = null;
  let resumeP: Promise<void> | undefined;
  if (wantMic) {
    audioCtx = getAudioContext();
    if (!audioCtx) errors.push('AudioContext unavailable');
    else resumeP = audioCtx.resume().catch(() => undefined);
  }

  const motion = typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!md?.getUserMedia) {
    errors.push('getUserMedia unavailable (needs HTTPS and a modern browser)');
    return { videoStream: null, audioStream: null, audioCtx, caps: { camera: false, mic: false, motion }, errors };
  }

  let videoTracks: MediaStreamTrack[] = [];
  let audioTracks: MediaStreamTrack[] = [];

  if (wantCam || wantMic) {
    try {
      const s = await md.getUserMedia({ video: wantCam ? VIDEO_C : false, audio: wantMic ? AUDIO_C : false });
      videoTracks = s.getVideoTracks();
      audioTracks = s.getAudioTracks();
    } catch (e) {
      errors.push(errText('camera+mic', e));
      // Degrade: try each device on its own.
      if (wantCam) {
        try { videoTracks = (await md.getUserMedia({ video: VIDEO_C, audio: false })).getVideoTracks(); }
        catch (e2) {
          errors.push(errText('camera', e2));
          try { videoTracks = (await md.getUserMedia({ video: true, audio: false })).getVideoTracks(); } catch { /* none */ }
        }
      }
      if (wantMic) {
        try { audioTracks = (await md.getUserMedia({ video: false, audio: AUDIO_C })).getAudioTracks(); }
        catch (e3) {
          errors.push(errText('mic', e3));
          try { audioTracks = (await md.getUserMedia({ video: false, audio: true })).getAudioTracks(); } catch { /* none */ }
        }
      }
    }
  }

  await resumeP;
  // iOS sometimes needs a second resume once the mic is live.
  if (audioCtx && audioCtx.state === 'suspended') await audioCtx.resume().catch(() => undefined);

  const videoStream = videoTracks.length ? new MediaStream(videoTracks) : null;
  const audioStream = audioTracks.length ? new MediaStream(audioTracks) : null;
  return {
    videoStream,
    audioStream,
    audioCtx: audioStream ? audioCtx : audioCtx,
    caps: { camera: !!videoStream, mic: !!audioStream, motion },
    errors,
  };
}

/** Stops all tracks (e.g. on page leave). */
export function stopMedia(h: MediaHandles | null) {
  h?.videoStream?.getTracks().forEach((t) => t.stop());
  h?.audioStream?.getTracks().forEach((t) => t.stop());
}
