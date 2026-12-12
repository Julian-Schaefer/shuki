import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  type EmbeddingModel,
  embedMany,
  extractReasoningMiddleware,
  type LanguageModel,
  wrapLanguageModel,
} from "ai";

export * from "./chunk";
export * from "./metadata";
export * from "./tracing";

type AiEnv = {
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_CHAT_MODEL?: string;
  AI_EMBEDDING_MODEL?: string;
};

export type Ai = {
  chatModel: LanguageModel | null;
  embeddingModel: EmbeddingModel | null;
  embeddingModelId: string | null;
};

/** Any OpenAI-compatible API: OpenAI, Ollama (`/v1`), LM Studio, vLLM, OpenRouter, … */
export function createAi(env: AiEnv): Ai | null {
  if (!env.AI_BASE_URL) return null;
  const provider = createOpenAICompatible({
    name: "shuki-ai",
    baseURL: env.AI_BASE_URL,
    apiKey: env.AI_API_KEY,
  });
  return {
    chatModel: env.AI_CHAT_MODEL
      ? wrapLanguageModel({
          model: provider.chatModel(env.AI_CHAT_MODEL),
          // Reasoning models served without a separate reasoning field emit <think> blocks.
          middleware: extractReasoningMiddleware({ tagName: "think" }),
        })
      : null,
    embeddingModel: env.AI_EMBEDDING_MODEL ? provider.embeddingModel(env.AI_EMBEDDING_MODEL) : null,
    embeddingModelId: env.AI_EMBEDDING_MODEL ?? null,
  };
}

// nomic-embed models are trained with task prefixes and retrieve noticeably worse without them.
const taskPrefix = (modelId: string, kind: "document" | "query") =>
  modelId.includes("nomic-embed") ? `search_${kind}: ` : "";

export async function embedTexts(
  ai: Ai,
  texts: string[],
  kind: "document" | "query",
  batchSize = 32,
): Promise<number[][]> {
  if (!ai.embeddingModel || !ai.embeddingModelId) throw new Error("No embedding model configured");
  const prefix = taskPrefix(ai.embeddingModelId, kind);
  const embeddings: number[][] = [];
  for (let start = 0; start < texts.length; start += batchSize) {
    const { embeddings: batch } = await embedMany({
      model: ai.embeddingModel,
      values: texts.slice(start, start + batchSize).map((text) => prefix + text),
      // Indexing a paper takes dozens of batches, which would bury the chat traces.
      telemetry: kind === "document" ? { isEnabled: false } : { functionId: "embed-query" },
    });
    embeddings.push(...batch);
  }
  return embeddings;
}
