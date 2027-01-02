import { useCallback, useEffect, useRef, useState } from "react";
import { localPcmWav } from "./local-turns";
import micWorklet from "./nova-mic.worklet.js?url&no-inline";

export const DICTATION_LIMIT_MS = 60_000;

export type DictationPhase = "idle" | "starting" | "recording" | "transcribing";

/** Record the microphone and turn it into text on this device. */
export function useDictation(onText: (text: string) => void) {
  const [phase, setPhase] = useState<DictationPhase>("idle");
  const [download, setDownload] = useState("");
  const [error, setError] = useState("");
  const latest = useRef(onText);
  latest.current = onText;
  // Each start gets its own object, so work from a cancelled recording is ignored.
  const recording = useRef<{ frames: Float32Array[]; release: () => void; ready: boolean; transcribing?: boolean }>(undefined);

  const cancel = useCallback(() => {
    if (recording.current?.transcribing) void window.openAdminOS!.cancelDictation().catch(caught => setError(dictationError(caught)));
    recording.current?.release();
    recording.current = undefined;
    setPhase("idle");
  }, []);

  const finish = useCallback(async () => {
    const current = recording.current;
    if (!current || current.transcribing) return;
    if (!current.ready) return cancel();
    current.transcribing = true;
    current.release();
    setDownload("");
    setPhase("transcribing");
    try {
      const { text } = await window.openAdminOS!.dictate(Uint8Array.from(localPcmWav(current.frames)), language => {
        if (recording.current === current) setDownload(language);
      });
      if (recording.current !== current) return;
      if (text.trim()) latest.current(text.trim());
      else setError("No speech was recognized. Try again closer to the microphone.");
    } catch (caught) {
      if (recording.current === current) setError(dictationError(caught));
    }
    if (recording.current !== current) return;
    recording.current = undefined;
    setPhase("idle");
  }, [cancel]);

  const start = useCallback(async () => {
    if (recording.current) return;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let limit: ReturnType<typeof setTimeout> | undefined;
    const current = {
      ready: false,
      frames: [] as Float32Array[],
      release: () => {
        clearTimeout(limit);
        stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
        if (context && context.state !== "closed") void context.close();
        stream = undefined;
        context = undefined;
      },
    };
    recording.current = current;
    setError("");
    setPhase("starting");
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }, video: false,
      });
      if (recording.current !== current) return current.release();
      context = new AudioContext({ sampleRate: 16000 });
      if (context.sampleRate !== 16000) throw new Error("This microphone does not support 16000 Hz. Choose another input device, then try again.");
      await context.audioWorklet.addModule(micWorklet);
      if (recording.current !== current) return current.release();
      const node = new AudioWorkletNode(context, "nova-mic", { numberOfOutputs: 0 });
      node.port.onmessage = ({ data }: MessageEvent<{ frame: Float32Array }[]>) => {
        if (recording.current === current) current.frames.push(...data.map(({ frame }) => frame));
      };
      context.createMediaStreamSource(stream).connect(node);
      const track = stream.getAudioTracks()[0];
      if (track) track.onended = () => void finish();
      limit = setTimeout(() => void finish(), DICTATION_LIMIT_MS);
      current.ready = true;
      setPhase("recording");
    } catch (caught) {
      current.release();
      if (recording.current !== current) return;
      recording.current = undefined;
      setPhase("idle");
      setError(dictationError(caught));
    }
  }, [finish]);

  useEffect(() => cancel, [cancel]);

  return { phase, error, download, start, finish, cancel };
}

function dictationError(error: unknown): string {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone access was denied. Allow OpenAdminOS in your system microphone privacy settings, then dictate again.";
  if (name === "NotFoundError") return "No microphone is available. Connect an input device, then dictate again.";
  if (name === "NotReadableError") return "The microphone could not be opened. Check whether another app is using it, then try again.";
  return String(error instanceof Error ? error.message : error).replace(/^Error invoking remote method ['"][^'"]+['"]: (?:Error: )?/, "");
}
