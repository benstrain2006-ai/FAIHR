import { PDFDocument, StandardFonts } from "pdf-lib";
import { askJson as defaultAsk, type AskJson } from "@/lib/ai/claude";
import type { Posting } from "@/lib/types";

interface Raw { resume: string; employers: string[]; schools: string[] }

const SCHEMA = {
  type: "object",
  properties: {
    resume: { type: "string" },
    employers: { type: "array", items: { type: "string" } },
    schools: { type: "array", items: { type: "string" } },
  },
  required: ["resume", "employers", "schools"],
  additionalProperties: false,
};

const SYSTEM = `You tailor a resume to one job posting so it passes automated screening and reads well to a human.
You may: reorder sections and bullets, rewrite bullets to use the posting's wording where the original supports it, emphasise relevant skills, cut irrelevant detail, and write a 2-line summary at the top.
You must not: add any employer, job title, date, school, degree, certification, skill, tool or number that is not in the original resume.
Return the full tailored resume as plain text, plus the exact list of employer names and school names that appear in it.`;

const DEGREES = /\b(MBA|Ph\.?D|M\.?S\.?c?|M\.?A\.?|B\.?S\.?c?|B\.?A\.?|Bachelor|Master|Doctorate|Associate(?:'s)? degree|J\.?D\.?|M\.?D\.?)\b/gi;

function degreeSet(text: string): Set<string> {
  return new Set([...text.matchAll(DEGREES)].map((m) => m[0].replace(/\./g, "").toLowerCase()));
}

/** True when the draft only uses employers, schools and degrees found in the original. */
export function staysTruthful(original: string, draft: Raw): boolean {
  const lower = original.toLowerCase();
  if ([...draft.employers, ...draft.schools].some((name) => name.trim() && !lower.includes(name.trim().toLowerCase()))) return false;
  const allowed = degreeSet(original);
  return [...degreeSet(draft.resume)].every((d) => allowed.has(d));
}

export async function resumePdf(text: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const size = 10;
  const lineHeight = 13;
  const margin = 50;
  const width = 612 - margin * 2;
  const safe = text.replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/•/g, "-").replace(/[^\x20-\x7E\n -ÿ]/g, "");

  const lines: string[] = [];
  for (const para of safe.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }

  let page = doc.addPage([612, 792]);
  let y = 792 - margin;
  for (const l of lines) {
    if (y < margin) {
      page = doc.addPage([612, 792]);
      y = 792 - margin;
    }
    page.drawText(l, { x: margin, y, size, font });
    y -= lineHeight;
  }
  return Buffer.from(await doc.save());
}

export async function tailorResume(resume: string, posting: Posting, ask: AskJson = defaultAsk): Promise<{ text: string; pdf: Buffer; tailored: boolean }> {
  const req = {
    system: SYSTEM,
    user: `<resume>\n${resume.slice(0, 20000)}\n</resume>\n<posting title="${posting.title}">\n${posting.description.slice(0, 8000)}\n</posting>`,
    schema: SCHEMA,
    effort: "medium" as const,
    maxTokens: 8000,
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const draft = await ask<Raw>(attempt ? { ...req, user: req.user + "\n\nYour last draft added facts not in the original. Use only what the original resume says." } : req);
    if (draft && typeof draft.resume === "string" && draft.resume.trim() && staysTruthful(resume, draft)) {
      return { text: draft.resume.trim(), pdf: await resumePdf(draft.resume.trim()), tailored: true };
    }
  }
  return { text: resume, pdf: await resumePdf(resume), tailored: false };
}
