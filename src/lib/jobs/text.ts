const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&amp;": "&", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(lt|gt|amp|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? m);
}

export function stripHtml(html: string): string {
  return decodeEntities(decodeEntities(html).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** Finds a "$120,000 - $150,000" or "$120k–$150k" style range in free text. */
export function salaryFromText(text: string): { min: number | null; max: number | null } {
  const m = text.match(/\$\s?(\d{2,3}(?:,\d{3})?|\d{2,3}k)\s*(?:-|–|—|to)\s*\$?\s?(\d{2,3}(?:,\d{3})?|\d{2,3}k)/i);
  if (!m) return { min: null, max: null };
  const n = (s: string) => (/k$/i.test(s) ? Number(s.slice(0, -1)) * 1000 : Number(s.replace(/,/g, "")));
  return { min: n(m[1]), max: n(m[2]) };
}

export function looksRemote(location: string | null | undefined): boolean {
  return /\b(remote|anywhere)\b/i.test(location ?? "");
}

export async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}
