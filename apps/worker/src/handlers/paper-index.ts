import { chunkText, embedTexts, type TextSegment } from "@shuki/ai";
import {
  and,
  eq,
  exists,
  file,
  isNotNull,
  isNull,
  ne,
  or,
  paper,
  paperChunk,
  paperContent,
} from "@shuki/db";
import { enqueue, type JobHandler, queues } from "@shuki/jobs";
import type { WorkerContext } from "../context";
import { extractPdfPages, htmlToText } from "../lib/extract-text";

async function readSegments(ctx: WorkerContext, paperId: string): Promise<TextSegment[]> {
  const [pdf] = await ctx.db
    .select({ storageKey: file.storageKey })
    .from(file)
    .where(and(eq(file.paperId, paperId), eq(file.mimeType, "application/pdf")))
    .limit(1);
  if (pdf) {
    const object = await ctx.storage.get(pdf.storageKey);
    const pages = await extractPdfPages(
      new Uint8Array(await new Response(object.body).arrayBuffer()),
    );
    // Also feeds full-text search for PDFs.
    const content = pages.map((page) => page.text).join("\n\n");
    await ctx.db
      .insert(paperContent)
      .values({ paperId, content })
      .onConflictDoUpdate({ target: paperContent.paperId, set: { content } });
    return pages;
  }
  const [website] = await ctx.db
    .select({ html: paperContent.html, content: paperContent.content })
    .from(paperContent)
    .where(eq(paperContent.paperId, paperId));
  if (!website) return [];
  return [{ text: website.html ? htmlToText(website.html) : website.content }];
}

/** `paper.index`: extracts text, then chunks and embeds it for the paper chat. */
export const createIndexHandler =
  (ctx: WorkerContext): JobHandler<"paper.index"> =>
  async ({ paperId }, job) => {
    const current = await ctx.db.query.paper.findFirst({
      where: eq(paper.id, paperId),
      columns: { id: true, userId: true },
    });
    if (!current) return;

    try {
      const segments = await readSegments(ctx, paperId);
      const ai = ctx.ai;
      if (!ai?.embeddingModel || !ai.embeddingModelId) return;
      const model = ai.embeddingModelId;

      const chunks = chunkText(segments);
      const started = Date.now();
      const embeddings = await embedTexts(
        ai,
        chunks.map((chunk) => chunk.content),
        "document",
      );

      await ctx.db.transaction(async (tx) => {
        await tx.delete(paperChunk).where(eq(paperChunk.paperId, paperId));
        if (chunks.length) {
          await tx.insert(paperChunk).values(
            chunks.map((chunk, index) => ({
              paperId,
              userId: current.userId,
              index: chunk.index,
              content: chunk.content,
              page: chunk.page,
              embedding: embeddings[index] ?? [],
              embeddingModel: model,
            })),
          );
        }
        await tx
          .update(paper)
          .set({ indexedAt: new Date(), indexedModel: model, indexError: null })
          .where(eq(paper.id, paperId));
      });
      console.log(
        `[paper.index] paper ${paperId}: ${chunks.length} chunk(s) in ${Date.now() - started} ms`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const willRetry = job.retryCount < (queues["paper.index"].options.retryLimit ?? 0);
      if (!willRetry) {
        await ctx.db.update(paper).set({ indexError: message }).where(eq(paper.id, paperId));
      }
      console.error(`[paper.index] paper ${paperId} failed:`, message);
      throw error;
    }
  };

export function enqueueIndex(ctx: WorkerContext, paperId: string) {
  return enqueue(
    ctx.boss,
    "paper.index",
    { paperId },
    { singletonKey: `index:${paperId}`, singletonSeconds: 60 },
  );
}

/** Indexes papers saved before AI was configured, or with a different embedding model. */
export async function backfillIndex(ctx: WorkerContext): Promise<void> {
  const model = ctx.ai?.embeddingModelId;
  if (!model) return;
  const missing = await ctx.db
    .select({ id: paper.id })
    .from(paper)
    .where(
      and(
        eq(paper.status, "ready"),
        isNull(paper.indexError),
        or(isNull(paper.indexedAt), ne(paper.indexedModel, model)),
        or(
          exists(ctx.db.select().from(file).where(eq(file.paperId, paper.id))),
          exists(
            ctx.db
              .select()
              .from(paperContent)
              .where(and(eq(paperContent.paperId, paper.id), isNotNull(paperContent.html))),
          ),
        ),
      ),
    )
    .limit(1000);
  for (const { id } of missing) await enqueueIndex(ctx, id);
  if (missing.length) console.log(`[paper.index] queued ${missing.length} paper(s) for indexing`);
}
