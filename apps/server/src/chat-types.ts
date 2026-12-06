import type { UIMessage } from "ai";

export type ChatSource = { n: number; page: number | null; quote: string };

export type ChatMessage = UIMessage<never, { sources: ChatSource[] }>;
