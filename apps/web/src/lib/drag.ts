import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type DragEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { type FolderRow, subtreeIds } from "@/lib/folders";
import { trpc } from "@/lib/trpc";

export type DragItem =
  | { kind: "paper"; id: string; folderId: string | null }
  | { kind: "folder"; id: string; parentId: string | null };

// dataTransfer can't be read during dragover, so the dragged item is kept here.
let current: DragItem | null = null;

export function dragSource(item: DragItem) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      current = item;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-shuki", JSON.stringify(item));
    },
    onDragEnd: () => {
      current = null;
    },
  };
}

/** Whether `item` may be moved into `folderId` (`null` = library root). */
export function canMoveInto(item: DragItem, folderId: string | null, folders: FolderRow[]) {
  if (item.kind === "paper") return item.folderId !== folderId;
  if (item.parentId === folderId) return false;
  return folderId === null || !subtreeIds(folders, item.id).has(folderId);
}

export function useMoveItem() {
  const queryClient = useQueryClient();
  const options = {
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: trpc.folder.pathKey() }),
        queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() }),
      ]),
    onError: (error: { message: string }) => toast.error(error.message),
  };
  const movePaper = useMutation(trpc.paper.move.mutationOptions(options));
  const moveFolder = useMutation(trpc.folder.move.mutationOptions(options));
  return (item: DragItem, folderId: string | null) =>
    item.kind === "paper"
      ? movePaper.mutate({ ids: [item.id], folderId })
      : moveFolder.mutate({ id: item.id, parentId: folderId });
}

/** Drop zone for a folder (or the library root); `onHover` fires after hovering a while. */
export function useDropTarget(
  folderId: string | null,
  folders: FolderRow[],
  { onHover }: { onHover?: () => void } = {},
) {
  const move = useMoveItem();
  const [isOver, setIsOver] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const leave = () => {
    clearTimeout(hoverTimer.current);
    setIsOver(false);
  };
  const accept = (event: DragEvent) => {
    if (!current || !canMoveInto(current, folderId, folders)) return false;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    return true;
  };

  return {
    isOver,
    dropProps: {
      onDragEnter: (event: DragEvent) => {
        if (!accept(event)) return;
        setIsOver(true);
        clearTimeout(hoverTimer.current);
        if (onHover) hoverTimer.current = setTimeout(onHover, 600);
      },
      onDragOver: accept,
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) leave();
      },
      onDrop: (event: DragEvent) => {
        leave();
        if (!current || !canMoveInto(current, folderId, folders)) return;
        event.preventDefault();
        move(current, folderId);
        current = null;
      },
    },
  };
}
