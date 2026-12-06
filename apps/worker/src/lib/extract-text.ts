import type { TextSegment } from "@shuki/ai";
import { parseHTML } from "linkedom";

export async function extractPdfPages(pdf: Uint8Array): Promise<TextSegment[]> {
  const mupdf = await import("mupdf");
  const document = mupdf.Document.openDocument(pdf, "application/pdf");
  try {
    const pages: TextSegment[] = [];
    for (let index = 0; index < document.countPages(); index++) {
      const page = document.loadPage(index);
      const text = page.toStructuredText("preserve-whitespace");
      pages.push({ text: text.asText(), page: index + 1 });
      text.destroy();
      page.destroy();
    }
    return pages;
  } finally {
    document.destroy();
  }
}

const BLOCKS = "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, figcaption, tr, dt, dd";

/** Text of the reader-view HTML, so citations can be found again in the reader. */
export function htmlToText(html: string): string {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  for (const block of document.querySelectorAll(BLOCKS)) block.append("\n\n");
  return document.body?.textContent ?? "";
}
