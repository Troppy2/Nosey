import { expect, it } from "vitest";
import { daysAgo } from "./daysAgo";

it("counts calendar days, not 24 hour blocks", () => {
  const now = new Date(2026, 11, 26, 0, 30);
  expect(daysAgo(new Date(2026, 11, 26, 0, 5).toISOString(), now)).toBe("today");
  expect(daysAgo(new Date(2026, 11, 25, 23, 50).toISOString(), now)).toBe("yesterday");
  expect(daysAgo(new Date(2026, 11, 20, 12).toISOString(), now)).toBe("6 days ago");
  expect(daysAgo(new Date(2026, 11, 27, 12).toISOString(), now)).toBe("today");
});
