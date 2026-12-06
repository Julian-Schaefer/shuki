import { useChat } from "@ai-sdk/react";
import type { ChatMessage, ChatSource } from "@shuki/server/trpc";
import { useMutation, useQuery } from "@tanstack/react-query";
import { DefaultChatTransport } from "ai";
import {
  AlertCircleIcon,
  ArrowUpIcon,
  BrainIcon,
  Loader2Icon,
  RotateCcwIcon,
  SparklesIcon,
  SquareIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import "katex/dist/katex.min.css";
import Markdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

export type ChatState = "ready" | "indexing" | "disabled" | "error";

export function PaperChat({
  paperId,
  state,
  indexError,
  quote,
  onSource,
}: {
  paperId: string;
  state: ChatState;
  indexError?: string | null;
  /** Selected text to ask about; a new nonce prefills the input. */
  quote: { text: string; nonce: number } | null;
  onSource: (source: ChatSource) => void;
}) {
  const history = useQuery({
    ...trpc.chat.history.queryOptions({ paperId }),
    enabled: state === "ready",
  });

  if (state === "disabled") {
    return (
      <ChatMessageBox icon={<SparklesIcon />}>
        <p>The chat needs an AI provider.</p>
        <p className="text-xs">
          Set <code>AI_BASE_URL</code>, <code>AI_CHAT_MODEL</code> and{" "}
          <code>AI_EMBEDDING_MODEL</code> (e.g. Ollama or OpenAI) and restart Shuki.
        </p>
      </ChatMessageBox>
    );
  }
  if (state === "error") {
    return (
      <ChatMessageBox icon={<AlertCircleIcon />}>
        <p>This paper could not be indexed.</p>
        {indexError && <p className="text-xs">{indexError}</p>}
      </ChatMessageBox>
    );
  }
  if (state === "indexing" || history.isPending) {
    return (
      <ChatMessageBox icon={<Loader2Icon className="animate-spin" />}>
        {state === "indexing" ? "Indexing the paper for the chat…" : "Loading…"}
      </ChatMessageBox>
    );
  }
  return (
    <ChatView
      key={paperId}
      paperId={paperId}
      initialMessages={history.data ?? []}
      quote={quote}
      onSource={onSource}
    />
  );
}

function ChatView({
  paperId,
  initialMessages,
  quote,
  onSource,
}: {
  paperId: string;
  initialMessages: ChatMessage[];
  quote: { text: string; nonce: number } | null;
  onSource: (source: ChatSource) => void;
}) {
  const transport = useMemo(
    () =>
      new DefaultChatTransport<ChatMessage>({
        api: `/api/papers/${paperId}/chat`,
        // The server keeps the history; only the new message travels.
        prepareSendMessagesRequest: ({ messages }) => ({ body: { message: messages.at(-1) } }),
      }),
    [paperId],
  );
  const { messages, sendMessage, status, stop, setMessages, error, clearError } =
    useChat<ChatMessage>({ id: paperId, messages: initialMessages, transport });
  const clear = useMutation(trpc.chat.clear.mutationOptions());
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    if (!quote) return;
    const quoted = quote.text.replace(/\s+/g, " ").trim().split("\n").join("\n> ");
    setInput(`> ${quoted}\n\n`);
    inputRef.current?.focus();
  }, [quote]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: follow new content while streaming
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);

  const submit = () => {
    const text = input.trim();
    if (!text || busy) return;
    clearError();
    void sendMessage({ text });
    setInput("");
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <span className="text-xs text-muted-foreground">Based on this paper only</span>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          disabled={!messages.length || busy || clear.isPending}
          onClick={() => clear.mutate({ paperId }, { onSuccess: () => setMessages([]) })}
          title="Start a new chat"
        >
          <RotateCcwIcon /> New chat
        </Button>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        {messages.length === 0 ? (
          <ChatMessageBox icon={<SparklesIcon />}>
            <p>Ask anything about this paper.</p>
            <p className="text-xs">
              Tip: select text in the document and click <strong>Ask</strong>.
            </p>
          </ChatMessageBox>
        ) : (
          <div className="flex flex-col gap-4">
            {messages.map((message) => (
              <Message key={message.id} message={message} onSource={onSource} />
            ))}
            {status === "submitted" && (
              <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
            )}
            {error && (
              <p className="flex items-center gap-2 text-xs text-destructive">
                <AlertCircleIcon className="size-3.5" />
                {error.message || "Something went wrong."}
              </p>
            )}
          </div>
        )}
      </div>
      <form
        className="shrink-0 border-t p-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="flex items-end gap-2 rounded-lg border bg-background p-1.5 focus-within:ring-2 focus-within:ring-ring/30">
          <textarea
            ref={inputRef}
            value={input}
            rows={1}
            placeholder="Ask about this paper…"
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
            className="field-sizing-content max-h-40 min-h-8 flex-1 resize-none bg-transparent px-1.5 py-1 text-sm outline-none placeholder:text-muted-foreground"
          />
          {busy ? (
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              onClick={() => stop()}
              title="Stop"
            >
              <SquareIcon />
            </Button>
          ) : (
            <Button type="submit" size="icon-sm" disabled={!input.trim()} title="Send (Enter)">
              <ArrowUpIcon />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

/** Turns `[2]` into a link the Markdown renderer maps to a source chip. */
const linkCitations = (text: string) => text.replace(/\[(\d{1,2})\](?!\()/g, "[$1](#source-$1)");

function Message({
  message,
  onSource,
}: {
  message: ChatMessage;
  onSource: (source: ChatSource) => void;
}) {
  if (message.role === "user") {
    const text = message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
    return (
      <div className="ml-8 self-end rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap">
        {text}
      </div>
    );
  }

  const sources = message.parts.find((part) => part.type === "data-sources")?.data ?? [];
  const reasoning = message.parts
    .map((part) => (part.type === "reasoning" ? part.text : ""))
    .join("")
    .trim();
  const text = message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");

  return (
    <div className="flex flex-col gap-2 text-sm">
      {reasoning && (
        <details className="group text-xs text-muted-foreground">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 select-none">
            <BrainIcon className="size-3.5" />
            {text ? "Thought process" : "Thinking…"}
          </summary>
          <p className="mt-1.5 border-l-2 pl-2 whitespace-pre-wrap">{reasoning}</p>
        </details>
      )}
      {text && (
        <div className="chat-markdown">
          <Markdown
            remarkPlugins={[remarkGfm, remarkMath]}
            rehypePlugins={[rehypeKatex]}
            components={{
              a: ({ href, children }) => {
                const n = href?.startsWith("#source-") ? Number(href.slice(8)) : null;
                const source = n ? sources.find((item) => item.n === n) : undefined;
                if (!source) {
                  return (
                    <a href={href} target="_blank" rel="noreferrer">
                      {children}
                    </a>
                  );
                }
                return (
                  <button
                    type="button"
                    onClick={() => onSource(source)}
                    title={`${source.page ? `p. ${source.page} – ` : ""}${source.quote}`}
                    className="mx-0.5 inline-flex h-4.5 min-w-4.5 cursor-pointer items-center justify-center rounded-sm bg-primary/10 px-1 align-baseline text-[0.7rem] font-medium text-primary hover:bg-primary/20"
                  >
                    {n}
                  </button>
                );
              },
            }}
          >
            {linkCitations(text)}
          </Markdown>
        </div>
      )}
    </div>
  );
}

function ChatMessageBox({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div
      className={cn(
        "flex h-full flex-col items-center justify-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground [&>svg]:size-6 [&>svg]:opacity-60",
      )}
    >
      {icon}
      {children}
    </div>
  );
}
