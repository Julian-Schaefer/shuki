import { describe, expect, it } from "vitest";
import { titleFromLayout } from "./pdf-title";

const line = (text: string, size: number, y: number, w = 300, h = size) => ({
  bbox: { x: 100, y, w, h },
  font: { size },
  text,
});
const body = Array.from({ length: 6 }, (_, i) => line(`Body text line ${i}`, 10, 300 + i * 12));

describe("titleFromLayout", () => {
  it("joins the largest lines at the top and skips the arXiv stamp", () => {
    const page = {
      blocks: [
        { type: "text", lines: [line("arXiv:1810.04805v2 [cs.CL] 24 May 2019", 20, 250, 20, 400)] },
        {
          type: "text",
          lines: [
            line("BERT: Pre-training of Deep Bidirectional Transformers for", 14, 71),
            line("Language Understanding", 14, 87),
          ],
        },
        { type: "text", lines: [line("Jacob Devlin", 11, 131), ...body] },
      ],
    };
    expect(titleFromLayout(page, 792)).toEqual({
      title: "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding",
      confident: true,
    });
  });

  it("is unsure about all-caps headers and same-size text further down", () => {
    const header = {
      blocks: [{ type: "text", lines: [line("ANNUAL REPORT", 24, 60), ...body] }],
    };
    expect(titleFromLayout(header, 792)?.confident).toBe(false);

    const repeated = {
      blocks: [
        {
          type: "text",
          lines: [line("Journal of Things", 16, 40), line("The Real Title", 16, 200), ...body],
        },
      ],
    };
    expect(titleFromLayout(repeated, 792)).toEqual({
      title: "Journal of Things",
      confident: false,
    });
  });

  it("ignores large text low on the page and pages without text", () => {
    const page = {
      blocks: [{ type: "text", lines: [line("A title", 12, 80), line("Footer", 30, 700)] }],
    };
    expect(titleFromLayout(page, 792)?.title).toBe("A title");
    expect(titleFromLayout({ blocks: [{ type: "image" }] }, 792)).toBeUndefined();
  });
});
