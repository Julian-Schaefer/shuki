import { type Ai, extractPaperMetadata } from "@shuki/ai";
import type { PaperAuthor } from "@shuki/db";

type StextLine = {
  bbox: { x: number; y: number; w: number; h: number };
  font: { size: number };
  text: string;
};
type StextPage = { blocks: { type: string; lines?: StextLine[] }[] };

export type TitleGuess = { title: string; confident: boolean };
export type PdfFrontMatter = { guess: TitleGuess | undefined; firstPage: string };

const JUNK_METADATA_TITLE =
  /^(untitled|microsoft (word|powerpoint)\b|document\d*$|slide \d|.*\.(docx?|pptx?|pdf|tex|dvi|indd)$)/i;

export function cleanTitle(value: string | undefined): string | undefined {
  const title = value?.replace(/\s+/g, " ").trim();
  return title && title.length >= 3 && title.length <= 500 ? title : undefined;
}

function isPlausibleMetadataTitle(title: string): boolean {
  return title.includes(" ") && !JUNK_METADATA_TITLE.test(title);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Papers set their title in the largest type near the top of the first page. */
export function titleFromLayout(page: StextPage, pageHeight: number): TitleGuess | undefined {
  const allLines = page.blocks.flatMap((block) =>
    block.type === "text" ? (block.lines ?? []) : [],
  );
  const lines = allLines.filter(
    (line) =>
      // Skips rotated text such as arXiv's side stamp.
      line.bbox.w > line.bbox.h &&
      line.bbox.y < pageHeight * 0.6 &&
      /\p{L}.*\p{L}/u.test(line.text) &&
      !/^arXiv:\d/.test(line.text.trim()),
  );
  if (!lines.length) return undefined;

  const largest = Math.max(...lines.map((line) => line.font.size));
  const titleLines = lines
    .filter((line) => Math.abs(line.font.size - largest) < 0.5)
    .sort((a, b) => a.bbox.y - b.bbox.y);
  const first = titleLines[0];
  if (!first) return undefined;

  const block: StextLine[] = [first];
  for (const line of titleLines.slice(1)) {
    const previous = block[block.length - 1] as StextLine;
    if (line.bbox.y - (previous.bbox.y + previous.bbox.h) > largest * 1.5) break;
    block.push(line);
  }
  const title = cleanTitle(block.map((line) => line.text).join(" "));
  if (!title) return undefined;

  const words = title.split(" ").length;
  const confident =
    largest >= median(allLines.map((line) => line.font.size)) * 1.25 &&
    block.length <= 4 &&
    words >= 2 &&
    words <= 40 &&
    // Same-size text elsewhere on the page is likely the real title or a section heading.
    titleLines.length === block.length &&
    title !== title.toUpperCase();
  return { title, confident };
}

export async function readPdfFrontMatter(pdf: Uint8Array): Promise<PdfFrontMatter> {
  const mupdf = await import("mupdf");
  const document = mupdf.Document.openDocument(pdf, "application/pdf");
  try {
    if (document.countPages() === 0) return { guess: undefined, firstPage: "" };
    const page = document.loadPage(0);
    const text = page.toStructuredText("preserve-whitespace");
    try {
      const firstPage = text.asText();
      const metadataTitle = cleanTitle(document.getMetaData("info:Title"));
      if (metadataTitle && isPlausibleMetadataTitle(metadataTitle)) {
        return { guess: { title: metadataTitle, confident: true }, firstPage };
      }
      const [, y0, , y1] = page.getBounds();
      return { guess: titleFromLayout(JSON.parse(text.asJSON()) as StextPage, y1 - y0), firstPage };
    } finally {
      text.destroy();
      page.destroy();
    }
  } finally {
    document.destroy();
  }
}

export type PdfMetadata = { title?: string; authors?: PaperAuthor[]; year?: number };

/** Asks the chat model only when the layout heuristic is unsure, since every call costs time. */
export async function identifyPdf(ai: Ai | null, pdf: Uint8Array): Promise<PdfMetadata> {
  const { guess, firstPage } = await readPdfFrontMatter(pdf);
  if (guess?.confident || !ai?.chatModel) return { title: guess?.title };
  try {
    const metadata = await extractPaperMetadata(ai, firstPage);
    return {
      title: metadata?.title ?? guess?.title,
      authors: metadata?.authors.length ? metadata.authors.map((name) => ({ name })) : undefined,
      year: metadata?.year ?? undefined,
    };
  } catch (error) {
    console.warn("[pdf-title] metadata from the chat model failed", error);
    return { title: guess?.title };
  }
}
