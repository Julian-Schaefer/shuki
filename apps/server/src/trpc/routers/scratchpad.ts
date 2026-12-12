import { and, eq, paper, paperScratchpad } from "@shuki/db";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../init";

const MAX_CONTENT_BYTES = 2_000_000;

export const scratchpadRouter = router({
  get: protectedProcedure.input(z.object({ paperId: z.uuid() })).query(async ({ ctx, input }) => {
    const found = await ctx.db.query.paperScratchpad.findFirst({
      where: and(
        eq(paperScratchpad.paperId, input.paperId),
        eq(paperScratchpad.userId, ctx.user.id),
      ),
      columns: { content: true, updatedAt: true },
    });
    return found ?? null;
  }),

  save: protectedProcedure
    .input(
      z.object({
        paperId: z.uuid(),
        content: z.array(z.unknown()).max(10_000),
        markdown: z.string().max(MAX_CONTENT_BYTES),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (JSON.stringify(input.content).length > MAX_CONTENT_BYTES) {
        throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: "Scratchpad is too large" });
      }
      const owned = await ctx.db.query.paper.findFirst({
        where: and(eq(paper.id, input.paperId), eq(paper.userId, ctx.user.id)),
        columns: { id: true },
      });
      if (!owned) throw new TRPCError({ code: "NOT_FOUND" });

      const values = { content: input.content, markdown: input.markdown };
      const [saved] = await ctx.db
        .insert(paperScratchpad)
        .values({ paperId: input.paperId, userId: ctx.user.id, ...values })
        .onConflictDoUpdate({
          target: paperScratchpad.paperId,
          set: { ...values, updatedAt: new Date() },
        })
        .returning({ updatedAt: paperScratchpad.updatedAt });
      return saved;
    }),
});
