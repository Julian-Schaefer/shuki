import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type DragEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { type FolderRow, foldersQuery, subtreeIds } from "@/lib/folders";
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

export type DropZone = "before" | "after" | "inside";
type TreeTarget = { kind: DragItem["kind"]; id: string; parentId: string | null };

const parentOf = (item: DragItem) => (item.kind === "paper" ? item.folderId : item.parentId);

function useReorder() {
  const queryClient = useQueryClient();
  const onError = (error: { message: string }) => toast.error(error.message);
  const reorderPapers = useMutation(trpc.paper.reorder.mutationOptions({ onError }));
  const reorderFolders = useMutation(trpc.folder.reorder.mutationOptions({ onError }));
  const moveFolder = useMutation(trpc.folder.move.mutationOptions({ onError }));

  return async (
    item: DragItem,
    target: TreeTarget,
    zone: "before" | "after",
    siblings: string[],
  ) => {
    const ids = siblings.filter((id) => id !== item.id);
    ids.splice(ids.indexOf(target.id) + (zone === "after" ? 1 : 0), 0, item.id);
    const order = new Map(ids.map((id, position) => [id, position]));

    // Optimistic, so the item doesn't jump back until the lists are refetched.
    if (item.kind === "paper") {
      queryClient.setQueriesData<
        { id: string; folderId: string | null; position: number | null }[]
      >({ queryKey: trpc.paper.list.pathKey() }, (papers) =>
        papers?.map((p) =>
          order.has(p.id)
            ? { ...p, folderId: target.parentId, position: order.get(p.id) ?? null }
            : p,
        ),
      );
    } else {
      queryClient.setQueryData(foldersQuery().queryKey, (folders) =>
        folders?.map((f) =>
          order.has(f.id)
            ? { ...f, parentId: target.parentId, position: order.get(f.id) ?? null }
            : f,
        ),
      );
    }

    try {
      if (item.kind === "paper") {
        await reorderPapers.mutateAsync({ folderId: target.parentId, ids });
      } else {
        if (item.parentId !== target.parentId) {
          await moveFolder.mutateAsync({ id: item.id, parentId: target.parentId });
        }
        await reorderFolders.mutateAsync({ parentId: target.parentId, ids });
      }
    } finally {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: trpc.folder.pathKey() }),
        queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() }),
      ]);
    }
  };
}

/**
 * Drop target for a sidebar item: the upper or lower edge reorders among the siblings of the
 * same kind, the middle of a folder moves the item into it.
 */
export function useTreeDropTarget(
  target: TreeTarget,
  {
    folders,
    siblings,
    onHover,
  }: { folders: FolderRow[]; siblings: string[]; onHover?: () => void },
) {
  const move = useMoveItem();
  const reorder = useReorder();
  const [zone, setZone] = useState<DropZone | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const zoneAt = (event: DragEvent): DropZone | null => {
    const item = current;
    if (!item || item.id === target.id) return null;
    const into = target.kind === "folder" && canMoveInto(item, target.id, folders);
    if (item.kind !== target.kind) return into ? "inside" : null;
    const rect = event.currentTarget.getBoundingClientRect();
    const y = (event.clientY - rect.top) / rect.height;
    if (item.kind === "folder") {
      if (y > 0.3 && y < 0.7) return into ? "inside" : null;
      const sameParent = parentOf(item) === target.parentId;
      if (!sameParent && !canMoveInto(item, target.parentId, folders)) return null;
      return y <= 0.3 ? "before" : "after";
    }
    return y < 0.5 ? "before" : "after";
  };

  const reset = () => {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = undefined;
    setZone(null);
  };

  return {
    zone,
    dropProps: {
      onDragOver: (event: DragEvent) => {
        const next = zoneAt(event);
        if (!next) {
          reset();
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setZone(next);
        if (next !== "inside") {
          clearTimeout(hoverTimer.current);
          hoverTimer.current = undefined;
        } else if (onHover && !hoverTimer.current) {
          hoverTimer.current = setTimeout(onHover, 600);
        }
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) reset();
      },
      onDrop: (event: DragEvent) => {
        const dropped = zoneAt(event);
        const item = current;
        reset();
        if (!dropped || !item) return;
        event.preventDefault();
        current = null;
        if (dropped === "inside") move(item, target.id);
        else void reorder(item, target, dropped, siblings);
      },
    },
  };
}
