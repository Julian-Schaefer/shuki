import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { takeFreshPage } from "@/lib/pages";
import { trpc } from "@/lib/trpc";

/** The paper or page title as an inline-editable heading. */
export function PageTitle({ paperId, title }: { paperId: string; title: string }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(title);
  const input = useRef<HTMLTextAreaElement>(null);
  const cancelled = useRef(false);

  const rename = useMutation(
    trpc.paper.rename.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() }),
      onError: (error) => {
        toast.error(error.message);
        setValue(title);
      },
    }),
  );

  useEffect(() => setValue(title), [title]);
  useEffect(() => {
    if (takeFreshPage(paperId)) input.current?.select();
  }, [paperId]);

  function commit() {
    if (cancelled.current) {
      cancelled.current = false;
      setValue(title);
      return;
    }
    const next = value.replace(/\s+/g, " ").trim();
    if (!next) setValue(title);
    else if (next !== title) rename.mutate({ id: paperId, title: next });
  }

  return (
    <textarea
      ref={input}
      rows={1}
      aria-label="Title"
      placeholder="Untitled"
      value={value}
      onChange={(event) => setValue(event.target.value.replace(/\n/g, ""))}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          cancelled.current = event.key === "Escape";
          event.currentTarget.blur();
        }
      }}
      className="field-sizing-content w-full resize-none overflow-hidden bg-transparent font-heading text-3xl leading-tight font-bold tracking-tight break-words outline-none placeholder:text-muted-foreground/50"
    />
  );
}
