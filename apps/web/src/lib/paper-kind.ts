import { FileTextIcon, GlobeIcon, type LucideIcon, StickyNoteIcon } from "lucide-react";

type Kind = { sourceType: string };

export const isPage = (item: Kind) => item.sourceType === "page";

export function paperIcon(item: Kind): LucideIcon {
  if (isPage(item)) return StickyNoteIcon;
  return item.sourceType === "url" ? GlobeIcon : FileTextIcon;
}

/** Search params for links to an item: papers open in the preview, pages have nothing to preview. */
export const itemSearch =
  (item: Kind & { id: string }) =>
  <T extends { preview?: string }>(prev: T) => ({
    ...prev,
    preview: isPage(item) ? undefined : item.id,
  });
