import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { scopeKey } from "./api";

/** Device-wide, shared with the learning module lessons. Empty means the Nosey voice. */
export const NARRATION_VOICE_KEY = "nosey_lm_voice_v2";

/** Voices that stream from the vendor's servers stop speeding up near 2x. */
const NETWORK_VOICE_RATE_MAX = 2;
export const NARRATION_RATE_MAX = 3;

export function maxRateForVoice(voice: SpeechSynthesisVoice | null): number {
  return voice && !voice.localService ? NETWORK_VOICE_RATE_MAX : NARRATION_RATE_MAX;
}

function savedVoiceURI(): string {
  try {
    return localStorage.getItem(scopeKey(NARRATION_VOICE_KEY)) ?? "";
  } catch {
    return "";
  }
}

/**
 * The listener's narration voice: the Nosey voice (empty URI) or one of the
 * device's own text to speech voices. The pick is remembered per device and is
 * the same one the lessons use. English voices come first, Google ones first
 * within that.
 */
export function useNarrationVoice() {
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceURI, setVoiceURI] = useState<string>(savedVoiceURI);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);

  // getVoices() is empty until the browser has loaded its list; voiceschanged says when it has.
  useEffect(() => {
    if (!supported) return;
    const load = () => setVoices(window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, [supported]);

  const voice = useMemo(() => voices.find((v) => v.voiceURI === voiceURI) ?? null, [voices, voiceURI]);
  voiceRef.current = voice;

  const options = useMemo(
    () =>
      [...voices].sort((a, b) => {
        const aEn = a.lang.toLowerCase().startsWith("en") ? 0 : 1;
        const bEn = b.lang.toLowerCase().startsWith("en") ? 0 : 1;
        if (aEn !== bEn) return aEn - bEn;
        const aGoogle = a.name.includes("Google") ? 0 : 1;
        const bGoogle = b.name.includes("Google") ? 0 : 1;
        if (aGoogle !== bGoogle) return aGoogle - bGoogle;
        return a.name.localeCompare(b.name);
      }),
    [voices],
  );

  const select = useCallback((uri: string) => {
    setVoiceURI(uri);
    try {
      if (uri) localStorage.setItem(scopeKey(NARRATION_VOICE_KEY), uri);
      else localStorage.removeItem(scopeKey(NARRATION_VOICE_KEY));
    } catch {
      // Private mode or a full quota: the choice just is not remembered.
    }
  }, []);

  return { supported, options, voiceURI, voice, voiceRef, select };
}
