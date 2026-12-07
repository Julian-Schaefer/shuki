import { OpenTelemetry } from "@ai-sdk/otel";
import { propagateAttributes } from "@langfuse/core";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { registerTelemetry } from "ai";

type TracingEnv = {
  NODE_ENV?: string;
  LANGFUSE_PUBLIC_KEY?: string;
  LANGFUSE_SECRET_KEY?: string;
  LANGFUSE_BASE_URL?: string;
};

export type Tracing = { shutdown: () => Promise<void> };

/** Sends AI SDK spans to Langfuse; a no-op unless the Langfuse keys are set. */
export function startTracing(env: TracingEnv): Tracing | null {
  if (!env.LANGFUSE_PUBLIC_KEY || !env.LANGFUSE_SECRET_KEY) return null;
  const provider = new NodeTracerProvider({
    spanProcessors: [
      new LangfuseSpanProcessor({
        publicKey: env.LANGFUSE_PUBLIC_KEY,
        secretKey: env.LANGFUSE_SECRET_KEY,
        baseUrl: env.LANGFUSE_BASE_URL,
        environment: env.NODE_ENV,
      }),
    ],
  });
  provider.register();
  registerTelemetry(new OpenTelemetry());
  return { shutdown: () => provider.shutdown() };
}

/** Tags every AI call made inside `fn` with Langfuse trace attributes (user, session, …). */
export const withTraceAttributes = propagateAttributes;

export { startActiveObservation } from "@langfuse/tracing";
