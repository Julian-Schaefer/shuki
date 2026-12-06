import { buildNeighborhood, type RawWork, toWork, WORK_FIELDS, type Work } from "./work";

export * from "./work";

const API = "https://api.openalex.org";
const DAY = 24 * 60 * 60 * 1000;

export class OpenAlexError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export type OpenAlex = ReturnType<typeof createOpenAlex>;

export function createOpenAlex({
  apiKey,
  fetch: fetchFn = globalThis.fetch,
  cacheSize = 500,
}: {
  apiKey?: string;
  fetch?: typeof fetch;
  cacheSize?: number;
} = {}) {
  // Keeps repeated graph hops within the (small) keyless daily budget.
  const cache = new Map<string, { at: number; value: unknown }>();

  async function get<T>(path: string, params: Record<string, string> = {}): Promise<T | null> {
    const query = new URLSearchParams({ select: WORK_FIELDS, ...params });
    const key = `${path}?${query}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < DAY) return hit.value as T;

    if (apiKey) query.set("api_key", apiKey);
    const response = await fetchFn(`${API}${path}?${query}`, {
      headers: { "User-Agent": "shuki (self-hosted paper library)" },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 404) return null;
    if (response.status === 429) {
      throw new OpenAlexError(
        "OpenAlex rate limit reached. Set OPENALEX_API_KEY for a larger daily budget.",
        429,
      );
    }
    if (!response.ok) throw new OpenAlexError(`OpenAlex responded ${response.status}`, 502);

    const value = (await response.json()) as T;
    cache.delete(key);
    cache.set(key, { at: Date.now(), value });
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value as string);
    return value;
  }

  const list = async (params: Record<string, string>) =>
    ((await get<{ results: RawWork[] }>("/works", params))?.results ?? []).map(toWork);

  const client = {
    /** `W…` id or a DOI. */
    async work(idOrDoi: string): Promise<Work | null> {
      const path = /^W\d+$/i.test(idOrDoi) ? idOrDoi.toUpperCase() : `doi:${idOrDoi}`;
      const raw = await get<RawWork>(`/works/${encodeURI(path)}`);
      return raw ? toWork(raw) : null;
    },

    search(query: string, limit = 10) {
      return list({ search: query.slice(0, 500), per_page: String(limit) });
    },

    async works(ids: string[]) {
      const chunks: string[][] = [];
      for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
      const results = await Promise.all(
        chunks.map((chunk) =>
          list({ filter: `openalex_id:${chunk.join("|")}`, per_page: String(chunk.length) }),
        ),
      );
      return results.flat();
    },

    citing(id: string, limit: number) {
      return list({
        filter: `cites:${id}`,
        sort: "cited_by_count:desc",
        per_page: String(limit),
      });
    },

    /** Center work plus its most cited references, most cited citations and related works. */
    async neighborhood(id: string, { references = 25, citations = 25, related = 10 } = {}) {
      const center = await client.work(id);
      if (!center) return null;
      const [refs, cites, rel] = await Promise.all([
        client.works(center.references.slice(0, 200)),
        client.citing(center.id, citations),
        client.works(center.related.slice(0, related)),
      ]);
      return buildNeighborhood(center, {
        references: refs.sort((a, b) => b.citedBy - a.citedBy).slice(0, references),
        citations: cites,
        related: rel,
      });
    },
  };
  return client;
}
