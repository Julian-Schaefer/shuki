import { FilePlusIcon, FolderPlusIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { NewPaperDialog } from "@/components/new-paper-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Floating "+" at the bottom of the library that fans out into its create actions. */
export function LibraryFab({
  folderId,
  folderLabel,
  onNewFolder,
}: {
  folderId: string | null;
  folderLabel: string;
  onNewFolder: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // Touch has no hover: the "+" toggles, and a tap elsewhere closes it again.
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <div className="pointer-events-none sticky bottom-10 z-20 mt-auto flex justify-center pt-6">
      <div
        ref={root}
        role="toolbar"
        aria-label="Add to library"
        data-open={open || undefined}
        onMouseLeave={() => setOpen(false)}
        onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
        className="group/fab pointer-events-auto flex items-stretch border bg-background/85 shadow-lg backdrop-blur-md transition-shadow hover:shadow-xl"
      >
        <Wing>
          <Button
            variant="ghost"
            className="h-12 rounded-none px-5"
            onClick={() => {
              setOpen(false);
              onNewFolder();
            }}
          >
            <FolderPlusIcon /> {folderLabel}
          </Button>
        </Wing>
        <Button
          size="icon"
          aria-label="Add to library"
          aria-expanded={open}
          className="size-12 rounded-none"
          onClick={() => setOpen((value) => !value)}
        >
          <PlusIcon className="size-5! transition-transform duration-300 group-hover/fab:rotate-45 group-has-focus-visible/fab:rotate-45 group-data-open/fab:rotate-45" />
        </Button>
        <Wing>
          <NewPaperDialog
            folderId={folderId}
            trigger={
              <Button
                variant="ghost"
                className="h-12 rounded-none px-5"
                onClick={() => setOpen(false)}
              >
                <FilePlusIcon /> Add paper
              </Button>
            }
          />
        </Wing>
      </div>
    </div>
  );
}

function Wing({ children }: { children: ReactNode }) {
  return (
    <div
      className={cn(
        "grid grid-cols-[0fr] opacity-0 transition-[grid-template-columns,opacity] duration-300 ease-out",
        "group-hover/fab:grid-cols-[1fr] group-hover/fab:opacity-100",
        "group-has-focus-visible/fab:grid-cols-[1fr] group-has-focus-visible/fab:opacity-100",
        "group-data-open/fab:grid-cols-[1fr] group-data-open/fab:opacity-100",
      )}
    >
      <div className="min-w-0 overflow-hidden">{children}</div>
    </div>
  );
}
