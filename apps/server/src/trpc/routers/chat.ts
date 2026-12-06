import { and, asc, chatMessage, eq } from "@shuki/db";
import { z } from "zod";
import type { ChatMessage } from "../../chat-types";
import { protectedProcedure, router } from "../init";

const byPaper = z.object({ paperId: z.uuid() });

export const chatRouter = router({
  history: protectedProcedure.input(byPaper).query(async ({ ctx, input }) => {
    const rows = await ctx.db
      .select({ id: chatMessage.id, role: chatMessage.role, parts: chatMessage.parts })
      .from(chatMessage)
      .where(and(eq(chatMessage.paperId, input.paperId), eq(chatMessage.userId, ctx.user.id)))
      .orderBy(asc(chatMessage.createdAt));
    return rows as ChatMessage[];
  }),

  clear: protectedProcedure.input(byPaper).mutation(async ({ ctx, input }) => {
    await ctx.db
      .delete(chatMessage)
      .where(and(eq(chatMessage.paperId, input.paperId), eq(chatMessage.userId, ctx.user.id)));
  }),
});
