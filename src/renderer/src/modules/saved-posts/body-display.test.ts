import { describe, expect, it } from "vitest";
import { tokenizeSavedPostBody } from "./body-display";

describe("tokenizeSavedPostBody", () => {
  it("tokenizes multiple HTTP(S) URLs and preserves punctuation and newlines", () => {
    const source = "Read https://example.com/a,\nthen https://example.org/b!";
    expect(tokenizeSavedPostBody(source)).toEqual([
      { type: "text", value: "Read" },
      { type: "text", value: " " },
      { type: "url", value: "https://example.com/a" },
      { type: "text", value: "," },
      { type: "text", value: "\n" },
      { type: "text", value: "then" },
      { type: "text", value: " " },
      { type: "url", value: "https://example.org/b" },
      { type: "text", value: "!" },
    ]);
  });

  it("leaves invalid schemes and malformed URL tokens as text", () => {
    expect(
      tokenizeSavedPostBody(
        "ftp://example.com javascript:alert(1) http:// bad://host http:foo",
      ),
    ).toEqual([
      { type: "text", value: "ftp://example.com" },
      { type: "text", value: " " },
      { type: "text", value: "javascript:alert(1)" },
      { type: "text", value: " " },
      { type: "text", value: "http://" },
      { type: "text", value: " " },
      { type: "text", value: "bad://host" },
      { type: "text", value: " " },
      { type: "text", value: "http:foo" },
    ]);
  });

  it("recognizes uppercase HTTP schemes and keeps wrapped URL punctuation as text", () => {
    expect(
      tokenizeSavedPostBody(
        '(HTTP://example.com/path) "https://example.org/path"',
      ),
    ).toEqual([
      { type: "text", value: "(" },
      { type: "url", value: "HTTP://example.com/path" },
      { type: "text", value: ")" },
      { type: "text", value: " " },
      { type: "text", value: '"' },
      { type: "url", value: "https://example.org/path" },
      { type: "text", value: '"' },
    ]);
  });

  it("marks photo tokens as display-only hidden and does not mutate input", () => {
    const source =
      "before pic.twitter.com/abc https://pic.twitter.com/def, after";
    const original = source;
    expect(tokenizeSavedPostBody(source)).toEqual([
      { type: "text", value: "before" },
      { type: "text", value: " " },
      { type: "hidden", value: "pic.twitter.com/abc" },
      { type: "text", value: " " },
      { type: "hidden", value: "https://pic.twitter.com/def" },
      { type: "text", value: "," },
      { type: "text", value: " " },
      { type: "text", value: "after" },
    ]);
    expect(source).toBe(original);
  });
});
