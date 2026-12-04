export const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** Cuts text to at most maxWords, ending at the last full sentence that fits when possible. */
export function trimWords(text: string, maxWords: number): string {
  if (wordCount(text) <= maxWords) return text.trim();
  const cut = text.trim().split(/\s+/).slice(0, maxWords).join(" ");
  const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return lastStop > cut.length / 2 ? cut.slice(0, lastStop + 1) : cut;
}

export function trimChars(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : t.slice(0, max - 1).replace(/\s+\S*$/, "") + "…";
}
