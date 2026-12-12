import { and, eq, file, paper } from "@shuki/db";
import type { JobHandler } from "@shuki/jobs";
import type { WorkerContext } from "../context";
import { markProcessing, recordFailure } from "../lib/paper-status";
import { identifyPdf, type PdfMetadata } from "../lib/pdf-title";
import { tryGenerateThumbnail } from "../lib/thumbnail";
import { enqueueIndex } from "./paper-index";

export const createPaperProcessHandler =
  (ctx: WorkerContext): JobHandler<"paper.process"> =>
  async ({ paperId, replaceTitle }, job) => {
    const { db, storage } = ctx;
    if (!(await markProcessing(db, paperId))) {
      console.warn(`[paper.process] paper ${paperId} no longer exists, skipping`);
      return;
    }

    try {
      const current = await db.query.paper.findFirst({
        where: eq(paper.id, paperId),
        columns: { authors: true, year: true },
      });
      const [pdf] = await db
        .select({ storageKey: file.storageKey })
        .from(file)
        .where(and(eq(file.paperId, paperId), eq(file.mimeType, "application/pdf")))
        .limit(1);

      let metadata: PdfMetadata = {};
      if (pdf && replaceTitle) {
        const object = await storage.get(pdf.storageKey);
        const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
        metadata = await identifyPdf(ctx.ai, bytes).catch((error) => {
          console.warn(`[paper.process] paper ${paperId}: no title extracted`, error);
          return {};
        });
      }

      await tryGenerateThumbnail(ctx, paperId);
      await db
        .update(paper)
        .set({
          title: metadata.title,
          authors: current?.authors.length ? undefined : metadata.authors,
          year: current?.year ?? metadata.year,
          status: "ready",
        })
        .where(eq(paper.id, paperId));
      await enqueueIndex(ctx, paperId);
      console.log(`[paper.process] paper ${paperId} ready`);
    } catch (error) {
      const retry = await recordFailure(db, { paperId, queue: "paper.process", job, error });
      if (retry) throw error;
    }
  };
