import { useNavigate, useSearch } from "@tanstack/react-router";
import type { MouseEvent } from "react";
import { isPage } from "@/lib/paper-kind";

export function usePreview() {
  const { preview } = useSearch({ from: "/_app" });
  const navigate = useNavigate();
  return {
    previewId: preview,
    open: (paperId: string, options?: { replace?: boolean }) =>
      navigate({ to: ".", search: (prev) => ({ ...prev, preview: paperId }), ...options }),
    close: () => navigate({ to: ".", search: (prev) => ({ ...prev, preview: undefined }) }),
  };
}

// Modified clicks keep the browser's link behavior (new tab/window).
const isPlainClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** Click previews a paper, double click opens its details. Pages have no preview and open directly. */
export function usePaperClick() {
  const navigate = useNavigate();
  const preview = usePreview();
  return (item: { id: string; sourceType: string }) => {
    const openDetails = () =>
      navigate({
        to: "/papers/$paperId",
        params: { paperId: item.id },
        search: (prev) => ({ ...prev, preview: isPage(item) ? undefined : item.id }),
      });
    return {
      onClick: (event: MouseEvent) => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        if (isPage(item)) void openDetails();
        else if (preview.previewId !== item.id) void preview.open(item.id);
      },
      onDoubleClick: (event: MouseEvent) => {
        event.preventDefault();
        void openDetails();
      },
    };
  };
}
