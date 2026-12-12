import { generateText } from "ai";
import { z } from "zod";
import type { Ai } from "./index";

export type PaperMetadata = { title: string | null; authors: string[]; year: number | null };

const metadataSchema = z.object({
  title: z.string().trim().min(3).max(500).nullable().catch(null),
  authors: z.array(z.string().trim().min(1).max(200)).max(100).catch([]),
  year: z.number().int().min(1500).max(2100).nullable().catch(null),
});

const SYSTEM = `You read the first page of a document and return its bibliographic metadata.
Answer with one JSON object and nothing else:
{"title": string | null, "authors": string[], "year": number | null}
- title: the document's own title exactly as written, without journal names, running heads or series names.
- authors: personal names only, without affiliations, emails or footnote marks.
- year: the publication year if the page states it, otherwise null.
Use null or [] for anything the page does not show.`;

/** Small local models sometimes wrap the object in prose or code fences. */
export function parseMetadata(text: string): PaperMetadata | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = metadataSchema.safeParse(JSON.parse(text.slice(start, end + 1)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function extractPaperMetadata(
  ai: Ai,
  firstPage: string,
): Promise<PaperMetadata | null> {
  if (!ai.chatModel || !firstPage.trim()) return null;
  const { text } = await generateText({
    model: ai.chatModel,
    system: SYSTEM,
    prompt: firstPage.slice(0, 6000),
    temperature: 0,
    maxOutputTokens: 2000,
    abortSignal: AbortSignal.timeout(120_000),
    telemetry: { functionId: "paper-metadata" },
  });
  return parseMetadata(text);
}
