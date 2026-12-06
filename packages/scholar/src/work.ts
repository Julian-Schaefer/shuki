export type Work = {
  /** OpenAlex short id, e.g. `W2896457183`. */
  id: string;
  title: string;
  authors: string[];
  year: number | null;
  venue: string | null;
  /** Bare and lowercase, e.g. `10.48550/arxiv.1810.04805`. */
  doi: string | null;
  arxivId: string | null;
  citedBy: number;
  abstract: string | null;
  pdfUrl: string | null;
  landingUrl: string | null;
  references: string[];
  related: string[];
};

export type WorkSummary = Omit<Work, "references" | "related">;

type RawLocation = {
  landing_page_url?: string | null;
  pdf_url?: string | null;
  source?: { display_name?: string | null } | null;
} | null;

export type RawWork = {
  id: string;
  doi?: string | null;
  display_name?: string | null;
  publication_year?: number | null;
  authorships?: { author?: { display_name?: string | null } | null }[];
  primary_location?: RawLocation;
  best_oa_location?: RawLocation;
  cited_by_count?: number | null;
  referenced_works?: string[];
  related_works?: string[];
  abstract_inverted_index?: Record<string, number[]> | null;
};

export const WORK_FIELDS = [
  "id",
  "doi",
  "display_name",
  "publication_year",
  "authorships",
  "primary_location",
  "best_oa_location",
  "cited_by_count",
  "referenced_works",
  "related_works",
  "abstract_inverted_index",
].join(",");

export const shortId = (id: string) => id.replace(/^https?:\/\/openalex\.org\//i, "");

export const normalizeDoi = (doi: string) =>
  doi
    .trim()
    .replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:)/i, "")
    .toLowerCase();

const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/;
const ARXIV_URL = /arxiv\.org\/(?:abs|pdf)\/([^?#\s]+?)(?:v\d+)?(?:\.pdf)?$/i;

export const arxivDoi = (arxivId: string) => `10.48550/arxiv.${arxivId.toLowerCase()}`;

/** arXiv id from an arxiv.org URL or a bare id like `1706.03762v7` (e.g. a PDF's file name). */
export function findArxivId(text: string | null | undefined) {
  if (!text) return null;
  const fromUrl = text.trim().match(ARXIV_URL)?.[1];
  if (fromUrl) return fromUrl;
  return (
    text
      .trim()
      .replace(/\.pdf$/i, "")
      .match(/^(?:arxiv:)?(\d{4}\.\d{4,5})(?:v\d+)?$/i)?.[1] ?? null
  );
}

export function reconstructAbstract(index: Record<string, number[]> | null | undefined) {
  if (!index) return null;
  const words: string[] = [];
  for (const [word, positions] of Object.entries(index)) {
    for (const position of positions) words[position] = word;
  }
  const text = words.filter(Boolean).join(" ").trim();
  return text || null;
}

export function toWork(raw: RawWork): Work {
  const doi = raw.doi ? normalizeDoi(raw.doi) : null;
  const location = raw.best_oa_location ?? raw.primary_location;
  const arxivUrl = [raw.primary_location?.landing_page_url, raw.best_oa_location?.landing_page_url]
    .map((url) => url?.match(ARXIV_URL)?.[1])
    .find(Boolean);
  return {
    id: shortId(raw.id),
    title: (raw.display_name ?? "Untitled").replace(/<[^>]+>/g, ""),
    authors: (raw.authorships ?? []).flatMap((a) =>
      a.author?.display_name ? [a.author.display_name] : [],
    ),
    year: raw.publication_year ?? null,
    venue: raw.primary_location?.source?.display_name ?? null,
    doi,
    arxivId: doi?.match(ARXIV_DOI)?.[1] ?? arxivUrl ?? null,
    citedBy: raw.cited_by_count ?? 0,
    abstract: reconstructAbstract(raw.abstract_inverted_index),
    pdfUrl: raw.best_oa_location?.pdf_url ?? null,
    landingUrl: location?.landing_page_url ?? (doi ? `https://doi.org/${doi}` : null),
    references: (raw.referenced_works ?? []).map(shortId),
    related: (raw.related_works ?? []).map(shortId),
  };
}

export function summarize({ references: _r, related: _l, ...summary }: Work): WorkSummary {
  return summary;
}

const normalizeTitle = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function bigrams(text: string) {
  const grams = new Map<string, number>();
  for (let i = 0; i < text.length - 1; i++) {
    const gram = text.slice(i, i + 2);
    grams.set(gram, (grams.get(gram) ?? 0) + 1);
  }
  return grams;
}

/** Dice coefficient on character bigrams of the normalized titles, 0..1. */
export function titleSimilarity(a: string, b: string) {
  const x = normalizeTitle(a);
  const y = normalizeTitle(b);
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const gx = bigrams(x);
  const gy = bigrams(y);
  let overlap = 0;
  for (const [gram, n] of gx) overlap += Math.min(n, gy.get(gram) ?? 0);
  return (2 * overlap) / (x.length - 1 + (y.length - 1));
}

/** Preprint and published versions share a title, so the most cited one wins. */
export function bestMatch<T extends Pick<Work, "title" | "citedBy">>(
  title: string,
  candidates: T[],
  threshold = 0.95,
): T | null {
  return (
    candidates
      .filter((c) => titleSimilarity(title, c.title) >= threshold)
      .sort((a, b) => b.citedBy - a.citedBy)[0] ?? null
  );
}

export type Relation = "reference" | "citation" | "related";
export type GraphNode = WorkSummary & { relation: Relation };
/** `cites`: source cites target. */
export type GraphEdge = { source: string; target: string; kind: "cites" | "related" };
export type Neighborhood = { center: WorkSummary; nodes: GraphNode[]; edges: GraphEdge[] };

export function buildNeighborhood(
  center: Work,
  groups: { references: Work[]; citations: Work[]; related: Work[] },
): Neighborhood {
  const nodes = new Map<string, Work & { relation: Relation }>();
  const add = (works: Work[], relation: Relation) => {
    for (const work of works) {
      if (work.id !== center.id && !nodes.has(work.id)) nodes.set(work.id, { ...work, relation });
    }
  };
  add(groups.references, "reference");
  add(groups.citations, "citation");
  add(groups.related, "related");

  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  const link = (source: string, target: string, kind: GraphEdge["kind"]) => {
    const key = kind === "cites" ? `${source}>${target}` : [source, target].sort().join("~");
    if (source === target || seen.has(key)) return;
    seen.add(key);
    edges.push({ source, target, kind });
  };
  for (const node of nodes.values()) {
    if (node.relation === "reference") link(center.id, node.id, "cites");
    else if (node.relation === "citation") link(node.id, center.id, "cites");
    else link(center.id, node.id, "related");
  }
  for (const node of nodes.values()) {
    for (const ref of node.references) {
      if (nodes.has(ref) || ref === center.id) link(node.id, ref, "cites");
    }
  }

  return {
    center: summarize(center),
    nodes: [...nodes.values()].map(({ references: _r, related: _l, ...rest }) => rest),
    edges,
  };
}
