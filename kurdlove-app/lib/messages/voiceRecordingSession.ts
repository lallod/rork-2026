import { createMediaActivity, type MediaActivity } from "@/lib/media/mediaActivity";

type Recorder = {
  uri: string | null;
  prepareToRecordAsync: () => Promise<void>;
  record: () => void;
  stop: () => Promise<void>;
};
type AudioPort = {
  requestPermission: () => Promise<{ granted: boolean }>;
  setMode: (mode: { allowsRecording: boolean; playsInSilentMode: boolean }) => Promise<void>;
};

// The audio mode is app-wide. Serialize leases so old cleanup cannot reset a new recorder.
let queue: Promise<unknown> = Promise.resolve();
let owner: object | null = null;
function serial<T>(run: () => Promise<T>): Promise<T> {
  const pending = queue.then(run);
  queue = pending.catch(() => undefined);
  return pending;
}

export function createVoiceRecordingSession(recorder: Recorder, audio: AudioPort, isSessionCurrent: () => boolean = () => true) {
  const identity = {};
  let generation = 0;
  let prepared = false;
  let recording = false;
  let finishing = false;
  let activity: MediaActivity | null = null;
  async function release() {
    if (owner !== identity) return;
    try {
      if (prepared) await recorder.stop();
    } finally {
      prepared = false;
      recording = false;
      // If reset fails, retain the lease rather than claim the microphone is released.
      await audio.setMode({ allowsRecording: false, playsInSilentMode: true });
      owner = null;
    }
  }
  function cancel() {
    generation += 1;
    activity?.dispose();
    activity = null;
    return serial(release);
  }
  return {
    get isRecording() { return recording; },
    async start(isCurrent: () => boolean): Promise<"recording" | "denied" | "cancelled"> {
      const attempt = generation;
      const owned = () => attempt === generation && isSessionCurrent() && isCurrent();
      const current = () => owned() && Boolean(activity?.isCurrent());
      return serial(async () => {
        if (!owned()) return "cancelled";
        if (owner) throw new Error("Could not start voice recording");
        activity = createMediaActivity(owned, () => { void cancel().catch(() => undefined); });
        try {
          const permission = await activity.dialog(() => audio.requestPermission());
          if (!current() || !permission) return "cancelled";
          if (!permission.granted) return "denied";
          owner = identity;
          await audio.setMode({ allowsRecording: true, playsInSilentMode: true });
          if (!current()) return "cancelled";
          prepared = true;
          await recorder.prepareToRecordAsync();
          if (!current()) return "cancelled";
          recorder.record();
          recording = true;
          return "recording";
        } finally {
          if (!recording || !current()) {
            activity?.dispose();
            activity = null;
            await release();
          }
        }
      });
    },
    async finish(isCurrent: () => boolean): Promise<string | null> {
      const attempt = generation;
      return serial(async () => {
        if (owner !== identity || !recording) return null;
        if (!isSessionCurrent() || !isCurrent() || !activity?.isCurrent()) {
          activity?.dispose(); activity = null;
          await release();
          return null;
        }
        let uri: string | null = null;
        const finishingActivity = activity;
        finishing = true;
        try {
          try {
            await recorder.stop();
            prepared = false;
            uri = recorder.uri;
          } finally {
            await release();
          }
          return attempt === generation && isSessionCurrent() && isCurrent() && finishingActivity.isCurrent() ? uri : null;
        } finally {
          finishing = false;
          finishingActivity.dispose();
          if (activity === finishingActivity) activity = null;
        }
      });
    },
    handleStatus(status: { hasError: boolean; isFinished: boolean; mediaServicesDidReset?: boolean }) {
      if (status.hasError || status.mediaServicesDidReset || (status.isFinished && recording && !finishing)) {
        void cancel().catch(() => undefined);
      }
    },
    cancel,
  };
}
