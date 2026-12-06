import { eq, paper, paperContent, sql } from "@shuki/db";
import { enqueue, type JobHandler } from "@shuki/jobs";
import type { WorkerContext } from "../context";
import { localizeImages } from "../lib/localize-images";

export const createImagesHandler =
  (ctx: WorkerContext): JobHandler<"paper.images"> =>
  async ({ paperId }) => {
    const [row] = await ctx.db
      .select({ userId: paper.userId, html: paperContent.html })
      .from(paper)
      .innerJoin(paperContent, eq(paperContent.paperId, paper.id))
      .where(eq(paper.id, paperId));
    if (!row?.html) return;
    const html = await localizeImages(ctx, { userId: row.userId, paperId, html: row.html });
    if (html === row.html) return;
    await ctx.db.update(paperContent).set({ html }).where(eq(paperContent.paperId, paperId));
    console.log(`[paper.images] paper ${paperId}: images stored`);
  };

/** Papers clipped before images were stored still point at the original sites. */
export async function backfillImages(ctx: WorkerContext): Promise<void> {
  const pending = await ctx.db
    .select({ id: paperContent.paperId })
    .from(paperContent)
    .where(sql`${paperContent.html} ~* '<img[^>]+(src|srcset)="https?://'`)
    .limit(1000);
  for (const { id } of pending) {
    await enqueue(
      ctx.boss,
      "paper.images",
      { paperId: id },
      { singletonKey: `images:${id}`, singletonSeconds: 60 * 60 },
    );
  }
  if (pending.length) console.log(`[paper.images] queued ${pending.length} paper(s)`);
}
