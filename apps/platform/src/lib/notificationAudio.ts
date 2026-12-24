/**
 * The staff notification tone. Web Audio may only start after a user gesture, so the context is
 * created/resumed by unlock() from a click or key press; play() never claims success otherwise.
 */
export interface NotificationAudio {
  unlock(): void;
  /** True only when a tone was actually scheduled on a running context in a visible tab. */
  play(): boolean;
  close(): void;
}

type AudioWindow = Pick<Window, "document"> & {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

const constructorOf = (win: AudioWindow) => win.AudioContext ?? win.webkitAudioContext;

export function notificationAudioSupported(win: AudioWindow): boolean {
  return typeof constructorOf(win) === "function";
}

export function createNotificationAudio(win: AudioWindow): NotificationAudio | null {
  const Context = constructorOf(win);
  if (typeof Context !== "function") return null;
  let context: AudioContext | null = null;
  return {
    unlock() {
      try {
        context ??= new Context();
        if (context.state === "suspended") void context.resume().catch(() => undefined);
      } catch {
        context = null;
      }
    },
    play() {
      if (!context || context.state !== "running" || win.document.visibilityState !== "visible")
        return false;
      const start = context.currentTime;
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.type = "sine";
      tone.frequency.setValueAtTime(880, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
      tone.connect(gain).connect(context.destination);
      tone.start(start);
      tone.stop(start + 0.26);
      return true;
    },
    close() {
      void context?.close().catch(() => undefined);
      context = null;
    },
  };
}
