import "@blocknote/shadcn/style.css";
import { BlockNoteSchema, defaultBlockSpecs, type PartialBlock } from "@blocknote/core";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/shadcn";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

// No uploads yet, and the CSP blocks external media URLs.
const {
  audio: _audio,
  file: _file,
  image: _image,
  video: _video,
  ...blockSpecs
} = defaultBlockSpecs;
const schema = BlockNoteSchema.create({ blockSpecs });
type ScratchpadBlock = PartialBlock<
  typeof schema.blockSchema,
  typeof schema.inlineContentSchema,
  typeof schema.styleSchema
>;

const SAVE_DELAY = 800;

export type SaveStatus = "idle" | "saving" | "saved";

export default function ScratchpadEditor({
  paperId,
  onStatusChange,
}: {
  paperId: string;
  onStatusChange: (status: SaveStatus) => void;
}) {
  const queryClient = useQueryClient();
  const getOptions = trpc.scratchpad.get.queryOptions({ paperId });
  const { data } = useSuspenseQuery({ ...getOptions, staleTime: Number.POSITIVE_INFINITY });
  const { resolvedTheme } = useTheme();

  const initialContent = data?.content.length ? (data.content as ScratchpadBlock[]) : undefined;
  const editor = useCreateBlockNote({ schema, initialContent });

  const setStatus = useRef(onStatusChange);
  setStatus.current = onStatusChange;
  const save = useMutation(
    trpc.scratchpad.save.mutationOptions({
      onError: (error) => toast.error(`Scratchpad not saved: ${error.message}`),
    }),
  );

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dirty = useRef(false);
  const flush = () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    const content = editor.document;
    // Keeps the cache current, so returning to this paper doesn't load a stale document.
    queryClient.setQueryData(getOptions.queryKey, (previous) => ({
      content,
      updatedAt: previous?.updatedAt ?? new Date(),
    }));
    setStatus.current("saving");
    save.mutate(
      { paperId, content, markdown: editor.blocksToMarkdownLossy(content) },
      {
        onSuccess: () => setStatus.current("saved"),
        onError: () => setStatus.current("idle"),
      },
    );
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    const onPageHide = () => flushRef.current();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      flushRef.current();
    };
  }, []);

  return (
    <BlockNoteView
      editor={editor}
      theme={resolvedTheme === "dark" ? "dark" : "light"}
      className="scratchpad"
      onChange={() => {
        dirty.current = true;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => flushRef.current(), SAVE_DELAY);
      }}
    />
  );
}
