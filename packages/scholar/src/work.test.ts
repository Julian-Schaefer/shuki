import { describe, expect, it, vi } from "vitest";
import { createOpenAlex } from "./index";
import {
  bestMatch,
  buildNeighborhood,
  findArxivId,
  type RawWork,
  reconstructAbstract,
  titleSimilarity,
  toWork,
  type Work,
} from "./work";

const bert: RawWork = {
  id: "https://openalex.org/W2896457183",
  doi: "https://doi.org/10.48550/arxiv.1810.04805",
  display_name: "BERT: Pre-training of <i>Deep</i> Bidirectional Transformers",
  publication_year: 2018,
  authorships: [{ author: { display_name: "Jacob Devlin" } }, { author: null }],
  primary_location: {
    landing_page_url: "http://arxiv.org/abs/1810.04805",
    pdf_url: "https://arxiv.org/pdf/1810.04805",
    source: { display_name: "arXiv (Cornell University)" },
  },
  best_oa_location: {
    landing_page_url: "http://arxiv.org/abs/1810.04805",
    pdf_url: "https://arxiv.org/pdf/1810.04805",
  },
  cited_by_count: 100,
  referenced_works: ["https://openalex.org/W1"],
  related_works: ["https://openalex.org/W9"],
  abstract_inverted_index: { We: [0], introduce: [1], BERT: [2, 4], and: [3] },
};

const work = (id: string, overrides: Partial<Work> = {}): Work => ({
  id,
  title: id,
  authors: [],
  year: null,
  venue: null,
  doi: null,
  arxivId: null,
  citedBy: 0,
  abstract: null,
  pdfUrl: null,
  landingUrl: null,
  references: [],
  related: [],
  ...overrides,
});

describe("toWork", () => {
  it("flattens an OpenAlex work", () => {
    expect(toWork(bert)).toEqual({
      id: "W2896457183",
      title: "BERT: Pre-training of Deep Bidirectional Transformers",
      authors: ["Jacob Devlin"],
      year: 2018,
      venue: "arXiv (Cornell University)",
      doi: "10.48550/arxiv.1810.04805",
      arxivId: "1810.04805",
      citedBy: 100,
      abstract: "We introduce BERT and BERT",
      pdfUrl: "https://arxiv.org/pdf/1810.04805",
      landingUrl: "http://arxiv.org/abs/1810.04805",
      references: ["W1"],
      related: ["W9"],
    });
  });

  it("returns null for a missing abstract", () => {
    expect(reconstructAbstract(null)).toBeNull();
  });
});

describe("findArxivId", () => {
  it("reads URLs and bare ids", () => {
    expect(findArxivId("https://arxiv.org/pdf/1512.03385")).toBe("1512.03385");
    expect(findArxivId("https://arxiv.org/abs/1706.03762v7")).toBe("1706.03762");
    expect(findArxivId("1706.03762v7.pdf")).toBe("1706.03762");
    expect(findArxivId("Attention 1706.03762")).toBeNull();
    expect(findArxivId("https://en.wikipedia.org/wiki/BERT")).toBeNull();
  });
});

describe("title matching", () => {
  it("ignores case and punctuation", () => {
    expect(titleSimilarity("Attention Is All You Need", "attention is all you need.")).toBe(1);
  });

  it("prefers the most cited of equally titled works", () => {
    const candidates = [
      work("W1", { title: "Deep Residual Learning for Image Recognition", citedBy: 10 }),
      work("W2", { title: "Deep residual learning for image recognition", citedBy: 500 }),
      work("W3", { title: "Deep Residual Learning for Image Recognition: A Survey", citedBy: 900 }),
    ];
    expect(bestMatch("Deep Residual Learning for Image Recognition", candidates)?.id).toBe("W2");
  });

  it("rejects loose matches", () => {
    expect(bestMatch("Word2Vec", [work("W1", { title: "BERT for everything" })])).toBeNull();
  });
});

describe("buildNeighborhood", () => {
  it("links center, neighbors and cross references", () => {
    const center = work("C", { references: ["R1", "R2"] });
    const graph = buildNeighborhood(center, {
      references: [work("R1", { references: ["R2"] }), work("R2")],
      citations: [work("X", { references: ["C", "R1"] }), work("R1")],
      related: [work("Y"), work("C")],
    });
    expect(graph.nodes.map((n) => [n.id, n.relation])).toEqual([
      ["R1", "reference"],
      ["R2", "reference"],
      ["X", "citation"],
      ["Y", "related"],
    ]);
    expect(graph.edges).toEqual([
      { source: "C", target: "R1", kind: "cites" },
      { source: "C", target: "R2", kind: "cites" },
      { source: "X", target: "C", kind: "cites" },
      { source: "C", target: "Y", kind: "related" },
      { source: "R1", target: "R2", kind: "cites" },
      { source: "X", target: "R1", kind: "cites" },
    ]);
    expect(graph.nodes[0]).not.toHaveProperty("references");
  });
});

describe("createOpenAlex", () => {
  it("caches responses and maps 404 to null", async () => {
    const fetch = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("W404") ? new Response("{}", { status: 404 }) : Response.json(bert),
    );
    const client = createOpenAlex({ fetch, apiKey: "secret" });
    expect((await client.work("W2896457183"))?.title).toContain("BERT");
    await client.work("W2896457183");
    expect(await client.work("W404")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(String(fetch.mock.calls[0]?.[0])).toContain("api_key=secret");
  });

  it("looks up DOIs without encoding the slash", async () => {
    const fetch = vi.fn(async (_url: string | URL | Request) => Response.json(bert));
    await createOpenAlex({ fetch }).work("10.48550/arxiv.1810.04805");
    expect(String(fetch.mock.calls[0]?.[0])).toContain("/works/doi:10.48550/arxiv.1810.04805?");
  });
});
