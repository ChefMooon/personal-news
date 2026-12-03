import { describe, expect, it } from "vitest";
import {
  formatStoppedNote,
  isSyncKey,
  sportsBadgeKey,
  sportsKey,
  syncKeysForSports,
} from "../sync";

describe("sync key helpers", () => {
  it("validates fixed keys and supported sport keys", () => {
    for (const key of [
      "weather",
      "astronomy",
      "youtube",
      "saved_posts",
      "sports:Baseball",
      "sports:Basketball",
      "sports:Ice Hockey",
      "sports-badges:Ice Hockey",
    ]) {
      expect(isSyncKey(key)).toBe(true);
    }
    for (const key of [
      "",
      "sports:Soccer",
      "sports-badges:Soccer",
      "sports:",
      "weather:extra",
      null,
      4,
    ]) {
      expect(isSyncKey(key)).toBe(false);
    }
  });

  it("builds keys and canonicalizes sport selections", () => {
    expect(sportsKey("Ice Hockey")).toBe("sports:Ice Hockey");
    expect(sportsBadgeKey("Basketball")).toBe("sports-badges:Basketball");
    expect(syncKeysForSports(["Ice Hockey", "Baseball", "Ice Hockey"])).toEqual(
      ["sports:Baseball", "sports:Ice Hockey"],
    );
  });

  it("formats stop notes from completed progress", () => {
    expect(formatStoppedNote({ completed: 0, total: 0 })).toBe("Stopped.");
    expect(formatStoppedNote({ completed: 2, total: 5 })).toBe(
      "Stopped, 2 of 5 updated.",
    );
  });
});
