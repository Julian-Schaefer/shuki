import { FilePlusIcon, FolderPlusIcon, PlusIcon, StickyNoteIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NewPaperDialog } from "@/components/new-paper-dialog";
import { Button } from "@/components/ui/button";
import { useCreatePage } from "@/lib/pages";

const itemClass = "h-10 w-full justify-start rounded-none px-4";

/** Floating "+" at the bottom of the library that opens its create actions upwards. */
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
  const createPage = useCreatePage();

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
        aria-orientation="vertical"
        aria-label="Add to library"
        data-open={open || undefined}
        onMouseLeave={() => setOpen(false)}
        onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
        className="group/fab pointer-events-auto flex flex-col items-center"
      >
        <div className="grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-300 ease-out group-hover/fab:grid-rows-[1fr] group-hover/fab:opacity-100 group-has-focus-visible/fab:grid-rows-[1fr] group-has-focus-visible/fab:opacity-100 group-data-open/fab:grid-rows-[1fr] group-data-open/fab:opacity-100">
          <div className="min-h-0 overflow-hidden">
            <div className="mb-2 flex w-52 translate-y-2 flex-col border bg-background/90 pb-1 backdrop-blur-md transition-transform duration-300 group-hover/fab:translate-y-0 group-has-focus-visible/fab:translate-y-0 group-data-open/fab:translate-y-0">
              <NewPaperDialog
                folderId={folderId}
                trigger={
                  <Button className={itemClass} onClick={() => setOpen(false)}>
                    <FilePlusIcon /> Add paper
                  </Button>
                }
              />
              <Button
                variant="ghost"
                className={itemClass}
                disabled={createPage.isPending}
                onClick={() => {
                  setOpen(false);
                  createPage.mutate({ folderId });
                }}
              >
                <StickyNoteIcon /> Add page
              </Button>
              <Button
                variant="ghost"
                className={itemClass}
                onClick={() => {
                  setOpen(false);
                  onNewFolder();
                }}
              >
                <FolderPlusIcon /> {folderLabel}
              </Button>
            </div>
          </div>
        </div>
        <Button
          size="icon"
          aria-label="Add to library"
          aria-expanded={open}
          className="size-12 rounded-none shadow-lg transition-shadow hover:shadow-xl"
          onClick={() => setOpen((value) => !value)}
        >
          <PlusIcon className="size-5! transition-transform duration-300 group-hover/fab:rotate-45 group-has-focus-visible/fab:rotate-45 group-data-open/fab:rotate-45" />
        </Button>
      </div>
    </div>
  );
}
