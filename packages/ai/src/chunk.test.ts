import { describe, expect, it } from "vitest";
import { chunkText, normalizeText } from "./chunk";

describe("normalizeText", () => {
  it("undoes PDF line wrapping but keeps paragraphs", () => {
    expect(normalizeText("Deep net-\nworks are\nhard to train.\n\nNew paragraph.")).toBe(
      "Deep networks are hard to train.\n\nNew paragraph.",
    );
  });
});

describe("chunkText", () => {
  const paragraph = (n: number) => `Paragraph ${n}. ${"word ".repeat(40).trim()}.`;

  it("keeps short documents in one chunk", () => {
    const chunks = chunkText([{ text: "Short text.", page: 1 }]);
    expect(chunks).toEqual([{ index: 0, content: "Short text.", page: 1 }]);
  });

  it("packs paragraphs up to the size and overlaps neighbours", () => {
    const text = Array.from({ length: 12 }, (_, n) => paragraph(n)).join("\n\n");
    const chunks = chunkText([{ text }], { size: 700, overlap: 250 });
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) expect(chunk.content.length).toBeLessThanOrEqual(900);
    const lastOfFirst = chunks[0]?.content.split("\n\n").at(-1);
    expect(chunks[1]?.content.startsWith(lastOfFirst ?? "∅")).toBe(true);
  });

  it("records the page a chunk starts on", () => {
    const chunks = chunkText(
      [
        { text: paragraph(1), page: 1 },
        { text: paragraph(2), page: 2 },
        { text: paragraph(3), page: 3 },
      ],
      { size: 300, overlap: 0 },
    );
    expect(chunks.map((chunk) => chunk.page)).toEqual([1, 2, 3]);
  });

  it("splits overlong paragraphs", () => {
    const chunks = chunkText([{ text: "x".repeat(2500) }], { size: 1000, overlap: 0 });
    expect(chunks.map((chunk) => chunk.content.length)).toEqual([1000, 1000, 500]);
  });
});
