import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/confirm-dialog";
import { MoveToFolderSubmenu, useMovePapers } from "@/components/move-to-folder-menu";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { isPage } from "@/lib/paper-kind";
import { usePreview } from "@/lib/preview";
import { trpc } from "@/lib/trpc";

/** `preview` is retained across navigation, so clear it explicitly if it shows the deleted paper. */
export function leaveDeletedPaper(navigate: ReturnType<typeof useNavigate>, paperId: string) {
  return navigate({
    to: "/",
    search: (prev) => ({ preview: prev.preview === paperId ? undefined : prev.preview }),
  });
}

export function confirmPaperDelete(
  confirm: ReturnType<typeof useConfirm>,
  item: { title: string; sourceType: string },
) {
  return confirm({
    title: isPage(item) ? "Delete page?" : "Delete paper?",
    description: isPage(item)
      ? `"${item.title}" will be deleted. This cannot be undone.`
      : `"${item.title}" will be deleted with its files and scratchpad. Your notes are kept. This cannot be undone.`,
    confirmLabel: "Delete",
    destructive: true,
  });
}

export function PaperActionsMenuItems({
  paper,
}: {
  paper: { id: string; title: string; folderId: string | null; sourceType: string };
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const preview = usePreview();
  const move = useMovePapers();
  const confirm = useConfirm();

  const remove = useMutation(
    trpc.paper.delete.mutationOptions({
      onSuccess: async () => {
        if (new RegExp(`^/(papers|read)/${paper.id}`).test(location.pathname)) {
          await leaveDeletedPaper(navigate, paper.id);
        } else if (preview.previewId === paper.id) {
          await preview.close();
        }
        await queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() });
        toast.success(`Deleted "${paper.title}"`);
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  return (
    <>
      <MoveToFolderSubmenu
        currentFolderId={paper.folderId}
        onSelect={(folderId) => move.mutate({ ids: [paper.id], folderId })}
      />
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        disabled={remove.isPending}
        onSelect={async () => {
          if (await confirmPaperDelete(confirm, paper)) remove.mutate({ id: paper.id });
        }}
      >
        <Trash2Icon />
        Delete
      </DropdownMenuItem>
    </>
  );
}
