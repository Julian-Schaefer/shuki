import { randomUUID } from "node:crypto";
import { embedTexts } from "@shuki/ai";
import { and, asc, chatMessage, cosineDistance, count, eq, paper, paperChunk } from "@shuki/db";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
} from "ai";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../app";
import type { ChatMessage, ChatSource } from "../chat-types";

const TOP_K = 6;
const HISTORY = 8;

const bodySchema = z.object({
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.literal("user"),
    parts: z.array(z.object({ type: z.literal("text"), text: z.string().min(1).max(8000) })).min(1),
  }),
});

/** Short, quote-able excerpt; the client uses it to find the passage in the document. */
const excerpt = (content: string) => {
  const first = content.split("\n\n").find((paragraph) => paragraph.length > 40) ?? content;
  return first.length > 160 ? `${first.slice(0, 160).replace(/\s+\S*$/, "")}` : first;
};

export const chatRoutes = new Hono<AppEnv>().post("/papers/:paperId/chat", async (c) => {
  const user = c.get("user");
  if (!user) throw new HTTPException(401);
  const { db, ai } = c.get("services");
  if (!ai?.chatModel || !ai.embeddingModel) {
    throw new HTTPException(503, { message: "AI is not configured" });
  }
  const chatModel = ai.chatModel;

  const paperId = c.req.param("paperId");
  if (!z.uuid().safeParse(paperId).success) throw new HTTPException(404);
  const current = await db.query.paper.findFirst({
    where: and(eq(paper.id, paperId), eq(paper.userId, user.id)),
    columns: { id: true, title: true },
  });
  if (!current) throw new HTTPException(404);

  const parsed = bodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new HTTPException(400, { message: "Invalid message" });
  const userMessage = parsed.data.message as ChatMessage;
  const question = parsed.data.message.parts.map((part) => part.text).join("\n");

  const [{ total } = { total: 0 }] = await db
    .select({ total: count() })
    .from(paperChunk)
    .where(eq(paperChunk.paperId, paperId));
  if (!total) throw new HTTPException(409, { message: "This paper is not indexed yet" });

  const columns = { index: paperChunk.index, content: paperChunk.content, page: paperChunk.page };
  const chunks =
    total <= TOP_K
      ? await db.select(columns).from(paperChunk).where(eq(paperChunk.paperId, paperId))
      : await db
          .select(columns)
          .from(paperChunk)
          .where(eq(paperChunk.paperId, paperId))
          .orderBy(
            cosineDistance(
              paperChunk.embedding,
              (await embedTexts(ai, [question], "query"))[0] ?? [],
            ),
          )
          .limit(TOP_K);
  chunks.sort((a, b) => a.index - b.index);

  const sources: ChatSource[] = chunks.map((chunk, i) => ({
    n: i + 1,
    page: chunk.page,
    quote: excerpt(chunk.content),
  }));
  const instructions = [
    `You answer questions about the paper or article "${current.title}".`,
    "Base your answer only on the numbered excerpts below and cite them inline like [1] or [2][3].",
    "If the excerpts do not contain the answer, say so instead of guessing.",
    "Answer in the language of the question. Be concise and use Markdown.",
    "",
    ...chunks.map(
      (chunk, i) => `[${i + 1}]${chunk.page ? ` (page ${chunk.page})` : ""}\n${chunk.content}`,
    ),
  ].join("\n");

  const history = (
    await db
      .select({ id: chatMessage.id, role: chatMessage.role, parts: chatMessage.parts })
      .from(chatMessage)
      .where(and(eq(chatMessage.paperId, paperId), eq(chatMessage.userId, user.id)))
      .orderBy(asc(chatMessage.createdAt))
  ).map((message) => message as ChatMessage);
  const messages = [...history, userMessage];

  const stream = createUIMessageStream<ChatMessage>({
    originalMessages: messages,
    generateId: randomUUID,
    execute: async ({ writer }) => {
      writer.write({ type: "data-sources", data: sources });
      const result = streamText({
        model: chatModel,
        instructions,
        messages: await convertToModelMessages(messages.slice(-HISTORY)),
      });
      writer.merge(result.toUIMessageStream({ sendStart: false }));
    },
    onError: (error) => {
      console.error("[chat]", error);
      return "The AI provider failed to answer.";
    },
    onFinish: async ({ responseMessage }) => {
      const now = Date.now();
      await db
        .insert(chatMessage)
        .values([
          {
            id: userMessage.id,
            userId: user.id,
            paperId,
            role: "user",
            parts: userMessage.parts,
            createdAt: new Date(now),
          },
          {
            id: responseMessage.id,
            userId: user.id,
            paperId,
            role: "assistant",
            parts: responseMessage.parts,
            createdAt: new Date(now + 1),
          },
        ])
        .onConflictDoNothing();
    },
  });
  return createUIMessageStreamResponse({ stream });
});
