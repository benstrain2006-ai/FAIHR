import { PDFParse } from "pdf-parse";

const MIN_CHARS = 200;

/** Pulls plain text out of a resume PDF. ok=false means the user should paste their resume instead. */
export async function extractResumeText(pdf: Buffer): Promise<{ text: string; ok: boolean }> {
  try {
    const parser = new PDFParse({ data: new Uint8Array(pdf) });
    const result = await parser.getText();
    await parser.destroy();
    const text = result.text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    return { text, ok: text.length >= MIN_CHARS };
  } catch {
    return { text: "", ok: false };
  }
}
