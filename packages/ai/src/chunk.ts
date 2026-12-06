export type TextSegment = { text: string; page?: number | null };
export type TextChunk = { index: number; content: string; page: number | null };

type Unit = { text: string; page: number | null };

const PARAGRAPH = "";

/** Undo PDF line wrapping: joins hyphenated words and single line breaks, keeps paragraphs. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/(\p{Ll})-\n(?=\p{Ll})/gu, "$1")
    .replace(/\n\s*\n/g, PARAGRAPH)
    .replace(/\s*\n\s*/g, " ")
    .replace(/[ \t]+/g, " ")
    .replaceAll(PARAGRAPH, "\n\n")
    .replace(/ ?\n\n ?/g, "\n\n")
    .trim();
}

function splitLong(text: string, size: number): string[] {
  if (text.length <= size) return [text];
  const sentences = text.split(/(?<=[.!?])\s+/);
  const parts: string[] = [];
  for (const sentence of sentences) {
    for (let start = 0; start < sentence.length; start += size) {
      parts.push(sentence.slice(start, start + size));
    }
  }
  return parts;
}

/**
 * Packs paragraphs (or sentences of long ones) into chunks of about `size` characters.
 * Each chunk starts with the tail of the previous one (`overlap`) and keeps the page it starts on.
 */
export function chunkText(
  segments: TextSegment[],
  { size = 1000, overlap = 150 }: { size?: number; overlap?: number } = {},
): TextChunk[] {
  const units: Unit[] = segments.flatMap((segment) =>
    normalizeText(segment.text)
      .split("\n\n")
      .filter(Boolean)
      .flatMap((paragraph) =>
        splitLong(paragraph, size).map((text) => ({ text, page: segment.page ?? null })),
      ),
  );

  const chunks: TextChunk[] = [];
  let current: Unit[] = [];
  let length = 0;
  const flush = () => {
    if (!current.length) return;
    chunks.push({
      index: chunks.length,
      content: current.map((unit) => unit.text).join("\n\n"),
      page: current[0]?.page ?? null,
    });
    const tail: Unit[] = [];
    let tailLength = 0;
    for (const unit of [...current].reverse()) {
      if (tailLength + unit.text.length > overlap) break;
      tail.unshift(unit);
      tailLength += unit.text.length;
    }
    current = tail;
    length = tailLength;
  };

  for (const unit of units) {
    if (length + unit.text.length > size && length > overlap) flush();
    current.push(unit);
    length += unit.text.length + 2;
  }
  if (current.length && (!chunks.length || length > overlap)) flush();
  return chunks;
}
