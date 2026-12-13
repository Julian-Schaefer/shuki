import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileUpIcon, PlusIcon } from "lucide-react";
import { type DragEvent, type FormEvent, type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePreview } from "@/lib/preview";
import { trpc, trpcClient } from "@/lib/trpc";
import { uploadPaperFile } from "@/lib/upload";
import { cn } from "@/lib/utils";

type NewPapers = { files: File[]; url: string };

const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

export function NewPaperDialog({
  folderId = null,
  trigger,
}: {
  folderId?: string | null;
  trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [url, setUrl] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const preview = usePreview();

  function reset() {
    setFiles([]);
    setUrl("");
    setDragging(false);
  }

  function addFiles(list: FileList | null) {
    const picked = Array.from(list ?? []);
    const pdfs = picked.filter(isPdf);
    if (pdfs.length < picked.length) toast.error("Only PDF files can be added");
    setFiles((current) => [...current, ...pdfs]);
  }

  // Each paper starts with a placeholder title; the worker replaces it with the real one.
  const create = useMutation({
    mutationFn: async ({ files, url }: NewPapers) => {
      const ids: string[] = [];
      if (url) {
        const paper = await trpcClient.paper.create.mutate({ url, folderId });
        ids.push(paper.id);
      }
      for (const file of files) {
        const paper = await trpcClient.paper.create.mutate({
          title: file.name.replace(/\.pdf$/i, ""),
          withFile: true,
          folderId,
        });
        await uploadPaperFile(paper.id, file, { extractTitle: true });
        ids.push(paper.id);
      }
      return ids;
    },
    onSuccess: async (ids) => {
      await queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() });
      setOpen(false);
      reset();
      toast.success(ids.length === 1 ? "Paper added" : `${ids.length} papers added`);
      if (ids.length === 1 && ids[0]) await preview.open(ids[0]);
    },
    onError: async (error) => {
      await queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() });
      toast.error(error.message);
    },
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = url.trim();
    if (trimmed && !/^https?:\/\/\S+$/i.test(trimmed)) {
      toast.error("Please enter a URL starting with http:// or https://");
      return;
    }
    if (!trimmed && !files.length) {
      toast.error("Choose a PDF or enter a URL");
      return;
    }
    create.mutate({ files, url: trimmed });
  }

  function onDrop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }

  const count = files.length + (url.trim() ? 1 : 0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm">
            <PlusIcon /> Add paper
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add to library</DialogTitle>
            <DialogDescription>
              Upload PDFs or paste a link. Shuki finds the title and saves links to PDFs as PDF.
            </DialogDescription>
          </DialogHeader>

          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              "flex flex-col items-center gap-2 rounded-lg border border-dashed border-muted-foreground/30 px-4 py-8 text-center text-sm text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
              dragging && "border-primary bg-muted/50",
            )}
          >
            <FileUpIcon className="size-6" />
            {files.length ? (
              <span className="text-foreground">
                {files.length === 1 ? files[0]?.name : `${files.length} PDFs selected`}
              </span>
            ) : (
              <span>
                Drop PDFs here or <span className="text-foreground underline">browse</span>
              </span>
            )}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            hidden
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = "";
            }}
          />

          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="url">Link to a website or PDF</Label>
            <Input
              id="url"
              type="url"
              inputMode="url"
              placeholder="https://…"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </div>

          <DialogFooter>
            <Button type="submit" disabled={create.isPending || count === 0}>
              {create.isPending ? "Adding…" : count > 1 ? `Add ${count} papers` : "Add paper"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
