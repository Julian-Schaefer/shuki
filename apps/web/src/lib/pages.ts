import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

let freshPageId: string | null = null;

/** True once for a page that was just created, so its title gets focus. */
export function takeFreshPage(id: string) {
  if (freshPageId !== id) return false;
  freshPageId = null;
  return true;
}

export function useCreatePage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation(
    trpc.paper.createPage.mutationOptions({
      onSuccess: async ({ id }) => {
        freshPageId = id;
        await queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() });
        await navigate({
          to: "/papers/$paperId",
          params: { paperId: id },
          search: (prev) => ({ ...prev, preview: undefined }),
        });
      },
      onError: (error) => toast.error(error.message),
    }),
  );
}
