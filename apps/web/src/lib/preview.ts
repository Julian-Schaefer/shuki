import { useNavigate, useSearch } from "@tanstack/react-router";
import type { MouseEvent } from "react";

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

/** Click previews a paper, double click opens its details. */
export function usePaperClick() {
  const navigate = useNavigate();
  const preview = usePreview();
  return (paperId: string) => ({
    onClick: (event: MouseEvent) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      if (preview.previewId !== paperId) void preview.open(paperId);
    },
    onDoubleClick: (event: MouseEvent) => {
      event.preventDefault();
      void navigate({
        to: "/papers/$paperId",
        params: { paperId },
        search: (prev) => ({ ...prev, preview: paperId }),
      });
    },
  });
}
