export type BodyToken =
  | { type: "text"; value: string }
  | { type: "url"; value: string }
  | { type: "hidden"; value: string };

const PHOTO_TOKEN = /^(?:https?:\/\/)?pic\.twitter\.com\/[^\s]+$/i;
const TRAILING_PUNCTUATION = /[.,!?;:]+$/;

export function tokenizeSavedPostBody(body: string): BodyToken[] {
  const tokens: BodyToken[] = [];
  const pieces = body.match(/\s+|\S+/g) ?? [];

  for (const piece of pieces) {
    if (/^\s+$/.test(piece)) {
      tokens.push({ type: "text", value: piece });
      continue;
    }
    const prefix = piece.match(/^[([\{"']+/)?.[0] ?? "";
    const withoutPrefix = prefix ? piece.slice(prefix.length) : piece;
    const suffix = withoutPrefix.match(/[)\]}"']*$/)?.[0] ?? "";
    const withoutWrapper = suffix
      ? withoutPrefix.slice(0, -suffix.length)
      : withoutPrefix;
    const punctuation = withoutWrapper.match(TRAILING_PUNCTUATION)?.[0] ?? "";
    const candidate = punctuation
      ? withoutWrapper.slice(0, -punctuation.length)
      : withoutWrapper;
    const trailing = punctuation + suffix;
    if (PHOTO_TOKEN.test(candidate)) {
      if (prefix) tokens.push({ type: "text", value: prefix });
      tokens.push({ type: "hidden", value: candidate });
      if (trailing) tokens.push({ type: "text", value: trailing });
      continue;
    }

    try {
      if (!/^https?:\/\//i.test(candidate))
        throw new Error("Unsupported URL scheme");
      const parsed = new URL(candidate);
      if (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        parsed.hostname
      ) {
        if (prefix) tokens.push({ type: "text", value: prefix });
        tokens.push({ type: "url", value: candidate });
        if (trailing) tokens.push({ type: "text", value: trailing });
        continue;
      }
    } catch {
      // Invalid URL tokens are rendered as their original text.
    }
    tokens.push({ type: "text", value: piece });
  }

  return tokens;
}
