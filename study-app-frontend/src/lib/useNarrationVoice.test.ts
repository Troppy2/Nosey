import { describe, expect, it } from "vitest";
import { maxRateForVoice, NARRATION_RATE_MAX } from "./useNarrationVoice";

function voice(localService: boolean): SpeechSynthesisVoice {
  return { localService } as SpeechSynthesisVoice;
}

describe("maxRateForVoice", () => {
  it("lets the Nosey voice and on-device voices use the full range", () => {
    expect(maxRateForVoice(null)).toBe(NARRATION_RATE_MAX);
    expect(maxRateForVoice(voice(true))).toBe(NARRATION_RATE_MAX);
  });

  it("caps voices streamed from a vendor at 2x", () => {
    expect(maxRateForVoice(voice(false))).toBe(2);
  });
});
