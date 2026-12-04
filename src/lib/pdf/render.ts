import { renderBlocksPdf, type Block } from "./fallback";

export type PdfEngine = "pdf-lib";

/** Renders a document to PDF with pdf-lib blocks. `html` is kept for callers but unused. */
export async function renderPdf(input: {
  html: string;
  blocks: Block[];
  title: string;
  footerLeft: string;
  headerLine?: string;
}): Promise<{ bytes: Uint8Array; engine: PdfEngine }> {
  const bytes = await renderBlocksPdf(input.blocks, { footer: input.footerLeft, headerLine: input.headerLine, title: input.title });
  return { bytes, engine: "pdf-lib" };
}
