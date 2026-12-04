import { describe, it, expect } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { extractResumeText } from "@/lib/resume";

async function pdfWithText(lines: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  lines.forEach((l, i) => page.drawText(l, { x: 40, y: 740 - i * 14, size: 10, font }));
  return Buffer.from(await doc.save());
}

describe("extractResumeText", () => {
  it("returns text from a text-based PDF", async () => {
    const lines = Array.from({ length: 30 }, (_, i) => `Line ${i}: Senior Software Engineer at Globex Corporation building systems`);
    const out = await extractResumeText(await pdfWithText(["Jane Doe Resume", ...lines]));
    expect(out.ok).toBe(true);
    expect(out.text).toContain("Globex Corporation");
  });

  it("flags a PDF with no readable text (e.g. a scan)", async () => {
    const out = await extractResumeText(await pdfWithText([]));
    expect(out.ok).toBe(false);
  });

  it("flags bytes that are not a PDF at all", async () => {
    const out = await extractResumeText(Buffer.from("not a pdf"));
    expect(out.ok).toBe(false);
  });
});
