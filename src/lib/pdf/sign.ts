import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

/*
 * Adds a signed "Acceptance" page to the end of an uploaded proposal PDF. Used when a client
 * signs a proposal we uploaded as a PDF (there is no acceptance section we can draw into).
 */

const MM = 72 / 25.4;
const RED = rgb(0xd7 / 255, 0x19 / 255, 0x20 / 255);
const INK = rgb(0x1f / 255, 0x21 / 255, 0x28 / 255);
const MUTED = rgb(0x6b / 255, 0x72 / 255, 0x80 / 255);

function clean(s: string): string {
  return (s ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

export async function appendSignaturePage(original: Uint8Array, input: {
  title: string;
  intro: string;
  rows: [string, string][];
  signature: { bytes: Uint8Array; contentType: string };
  signerName: string;
  signerDesignation: string;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(original, { ignoreEncryption: true });
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const last = pdf.getPages().at(-1);
  const size: [number, number] = last ? [last.getWidth(), last.getHeight()] : [210 * MM, 297 * MM];
  const page = pdf.addPage(size);
  const left = 18 * MM;
  let y = size[1] - 24 * MM;

  page.drawRectangle({ x: left, y: y + 14, width: 40, height: 3, color: RED });
  page.drawText(clean(input.title), { x: left, y, size: 16, font: bold, color: INK });
  y -= 22;
  page.drawText(clean(input.intro), { x: left, y, size: 9.5, font: regular, color: MUTED, maxWidth: size[0] - left * 2, lineHeight: 12 });
  y -= 30;
  for (const [k, v] of input.rows) {
    page.drawText(clean(k), { x: left, y, size: 9.5, font: regular, color: MUTED });
    page.drawText(clean(v), { x: left + 120, y, size: 9.5, font: bold, color: INK });
    y -= 15;
  }
  y -= 20;
  const img = input.signature.contentType === "image/png" ? await pdf.embedPng(input.signature.bytes) : await pdf.embedJpg(input.signature.bytes);
  const scale = Math.min(220 / img.width, 80 / img.height, 1);
  const w = img.width * scale;
  const h = img.height * scale;
  page.drawImage(img, { x: left, y: y - h, width: w, height: h });
  y -= h + 4;
  page.drawLine({ start: { x: left, y }, end: { x: left + Math.max(w, 200), y }, thickness: 0.8, color: INK });
  y -= 12;
  page.drawText("Signature", { x: left, y, size: 8, font: regular, color: MUTED });
  y -= 16;
  page.drawText(clean(input.signerName), { x: left, y, size: 10, font: bold, color: INK });
  y -= 13;
  page.drawText(clean(input.signerDesignation), { x: left, y, size: 9, font: regular, color: MUTED });
  return pdf.save();
}
