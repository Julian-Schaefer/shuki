import { createServer } from "node:http";
import { gunzipSync } from "node:zlib";
import { simulateReadableStream, streamText } from "ai";
import { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";
import { expect, it } from "vitest";
import { embedTexts } from "./index";
import { startActiveObservation, startTracing, withTraceAttributes } from "./tracing";

type Span = {
  name: string;
  traceId: string;
  attributes: { key: string; value: Record<string, unknown> }[];
};
type Export = { resourceSpans: { scopeSpans: { spans: Span[] }[] }[] };

async function captureLangfuse() {
  const bodies: string[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const json = req.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body;
      bodies.push(json.toString());
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => server.close(),
    raw: () => bodies.join("\n"),
    spans: () =>
      bodies
        .map((body) => JSON.parse(body) as Export)
        .flatMap((e) => e.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans)))
        .map((span) => ({
          name: span.name,
          traceId: span.traceId,
          attributes: Object.fromEntries(
            span.attributes.map(({ key, value }) => [key, Object.values(value)[0]]),
          ),
        })),
  };
}

const embeddingModel = new MockEmbeddingModelV4({
  doEmbed: async ({ values }) => ({ embeddings: values.map(() => [1, 0]), warnings: [] }),
});
const ai = { chatModel: null, embeddingModel, embeddingModelId: "mock" };

const chatModel = new MockLanguageModelV4({
  doStream: async () => ({
    stream: simulateReadableStream({
      chunks: [
        { type: "text-start", id: "t" },
        { type: "text-delta", id: "t", delta: "The answer" },
        { type: "text-end", id: "t" },
        {
          type: "finish",
          finishReason: { unified: "stop", raw: undefined },
          logprobs: undefined,
          usage: {
            inputTokens: { total: 3, noCache: 3, cacheRead: undefined, cacheWrite: undefined },
            outputTokens: { total: 2, text: 2, reasoning: undefined },
          },
        },
      ],
    }),
  }),
});

it("is off without Langfuse keys", () => {
  expect(startTracing({})).toBeNull();
});

// Mirrors the paper chat route in apps/server.
it("traces a chat request as one nested trace", async () => {
  const langfuse = await captureLangfuse();
  const tracing = startTracing({
    LANGFUSE_PUBLIC_KEY: "pk-lf-test",
    LANGFUSE_SECRET_KEY: "sk-lf-test",
    LANGFUSE_BASE_URL: langfuse.baseUrl,
  });

  await embedTexts(ai, ["Indexed paper text"], "document");

  const trace = {
    userId: "user-1",
    sessionId: "first-message-1",
    traceName: "paper-chat",
    metadata: { paperId: "paper-1" },
  };
  await withTraceAttributes(trace, () =>
    startActiveObservation(
      "paper-chat",
      async (observation) => {
        observation.update({ input: "The question" });
        await startActiveObservation(
          "retrieve-passages",
          async (retriever) => {
            retriever.update({ input: "The question" });
            await embedTexts(ai, ["The question"], "query");
            retriever.update({ output: [{ index: 0, page: 1 }] });
          },
          { asType: "retriever" },
        );
        const result = streamText({
          model: chatModel,
          instructions: "Excerpt: Retrieved paper text",
          prompt: "The question",
          telemetry: { functionId: "paper-chat" },
        });
        observation.update({ output: await result.text }).end();
      },
      { asType: "chain", endOnExit: false },
    ),
  );

  await tracing?.shutdown();
  langfuse.close();

  const spans = langfuse.spans();
  const byName = (name: string) => spans.find((span) => span.name === name)?.attributes;
  // One trace: the document embedding, made outside the request, is not exported at all.
  expect(new Set(spans.map((span) => span.traceId)).size).toBe(1);
  expect(byName("paper-chat")).toMatchObject({
    "langfuse.observation.type": "chain",
    "user.id": "user-1",
    "session.id": "first-message-1",
    "langfuse.observation.input": "The question",
    "langfuse.observation.output": "The answer",
  });
  expect(byName("retrieve-passages")).toMatchObject({ "langfuse.observation.type": "retriever" });
  const chat = spans.find((span) => span.attributes["gen_ai.operation.name"] === "chat");
  expect(chat?.attributes).toMatchObject({
    "session.id": "first-message-1",
    "langfuse.trace.metadata.paperId": JSON.stringify("paper-1"),
  });
  expect(chat?.attributes["gen_ai.system_instructions"]).toContain("Retrieved paper text");
  expect(langfuse.raw()).not.toContain("Indexed paper text");
});
