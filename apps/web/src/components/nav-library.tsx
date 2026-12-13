import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import {
  ChevronRightIcon,
  FolderIcon,
  FolderOpenIcon,
  LibraryIcon,
  Loader2Icon,
  MoreHorizontalIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { FolderActionsMenuItems } from "@/components/folder-actions";
import { FolderDialog, useFolderDialog } from "@/components/folder-dialogs";
import { PaperActionsMenuItems } from "@/components/paper-actions";
import { isBusy } from "@/components/status-badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { type DropZone, dragSource, useDropTarget, useTreeDropTarget } from "@/lib/drag";
import {
  buildFolderTree,
  byPosition,
  type FolderNode,
  type FolderRow,
  folderPath,
  foldersQuery,
} from "@/lib/folders";
import { itemSearch, paperIcon } from "@/lib/paper-kind";
import { type RouterOutputs, trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

type LibrarySearch = { view?: string; tag?: string; folder?: string };
type PaperItem = RouterOutputs["paper"]["list"][number];

const dropHighlight = "bg-sidebar-accent ring-1 ring-sidebar-ring";

type TreeContext = {
  dialog: ReturnType<typeof useFolderDialog>;
  folders: FolderRow[];
  papersByFolder: Map<string | null, PaperItem[]>;
  /** Expanded to reveal the current folder or paper. */
  expandIds: Set<string>;
  activeFolderId: string | undefined;
  activePaperId: string | undefined;
};

export function NavLibrary() {
  const location = useLocation();
  const folders = useQuery(foldersQuery());
  const dialog = useFolderDialog();
  const rows = folders.data ?? [];
  const tree = buildFolderTree(rows);
  const papers = useQuery({
    ...trpc.paper.list.queryOptions(),
    refetchInterval: (query) => (query.state.data?.some((p) => isBusy(p.status)) ? 3000 : false),
  });
  const papersByFolder = new Map<string | null, PaperItem[]>();
  for (const paper of [...(papers.data ?? [])].sort(byPosition((p) => p.title))) {
    const list = papersByFolder.get(paper.folderId) ?? [];
    list.push(paper);
    papersByFolder.set(paper.folderId, list);
  }

  const onLibrary = location.pathname === "/" || location.pathname.startsWith("/papers");
  const search = (location.pathname === "/" ? location.search : {}) as LibrarySearch;
  const isRoot = location.pathname === "/" && !search.view && !search.tag && !search.folder;
  const activePaperId = location.pathname.match(/^\/papers\/([^/]+)/)?.[1];
  const activePaperFolder = papers.data?.find((p) => p.id === activePaperId)?.folderId;
  const ctx: TreeContext = {
    dialog,
    folders: rows,
    papersByFolder,
    expandIds: new Set(
      folderPath(rows, activePaperId ? activePaperFolder : search.folder).map((f) => f.id),
    ),
    activeFolderId: search.folder,
    activePaperId,
  };

  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (onLibrary) setOpen(true);
  }, [onLibrary]);
  const rootDrop = useDropTarget(null, rows);

  return (
    <Collapsible asChild open={open} onOpenChange={setOpen} className="group/collapsible">
      <SidebarMenuItem>
        <SidebarMenuButton
          asChild
          tooltip="Library"
          isActive={isRoot}
          className={cn(rootDrop.isOver && dropHighlight)}
          {...rootDrop.dropProps}
        >
          <Link to="/">
            <LibraryIcon />
            <span>Library</span>
          </Link>
        </SidebarMenuButton>
        <CollapsibleTrigger asChild>
          <SidebarMenuAction className="transition-transform duration-200 data-[state=open]:rotate-90">
            <ChevronRightIcon />
            <span className="sr-only">Toggle library</span>
          </SidebarMenuAction>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            <SidebarMenuSubItem>
              <SidebarMenuSubButton asChild isActive={search.view === "all"}>
                <Link to="/" search={{ view: "all" }}>
                  <span>All papers</span>
                </Link>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
            {tree.map((node) => (
              <FolderTreeItem key={node.id} node={node} siblings={idsOf(tree)} ctx={ctx} />
            ))}
            {papersByFolder.get(null)?.map((paper, _, list) => (
              <PaperTreeItem key={paper.id} paper={paper} siblings={idsOf(list)} ctx={ctx} />
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
        <FolderDialog state={dialog.state} onClose={dialog.close} />
      </SidebarMenuItem>
    </Collapsible>
  );
}

const idsOf = (items: { id: string }[]) => items.map((item) => item.id);

function DropLine({ zone }: { zone: DropZone | null }) {
  if (zone !== "before" && zone !== "after") return null;
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-1 z-10 h-0.5 bg-sidebar-ring",
        zone === "before" ? "-top-px" : "-bottom-px",
      )}
    />
  );
}

const iconButton =
  "absolute top-1.5 flex size-4 items-center justify-center text-sidebar-foreground/70 outline-hidden ring-sidebar-ring hover:text-sidebar-accent-foreground focus-visible:ring-2 [&>svg]:size-3.5";

function FolderTreeItem({
  node,
  siblings,
  ctx,
}: {
  node: FolderNode;
  siblings: string[];
  ctx: TreeContext;
}) {
  const { isMobile } = useSidebar();
  const { dialog } = ctx;
  const papers = ctx.papersByFolder.get(node.id) ?? [];
  const hasChildren = node.children.length > 0 || papers.length > 0;
  const shouldExpand = ctx.expandIds.has(node.id);
  const [open, setOpen] = useState(shouldExpand);
  useEffect(() => {
    if (shouldExpand) setOpen(true);
  }, [shouldExpand]);

  const drop = useTreeDropTarget(
    { kind: "folder", id: node.id, parentId: node.parentId },
    { folders: ctx.folders, siblings, onHover: () => setOpen(true) },
  );
  const Icon = open && hasChildren ? FolderOpenIcon : FolderIcon;

  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <SidebarMenuSubItem>
        <SidebarMenuSubButton
          asChild
          isActive={ctx.activeFolderId === node.id}
          className={cn("peer/folder pr-7 pl-6", drop.zone === "inside" && dropHighlight)}
          {...dragSource({ kind: "folder", id: node.id, parentId: node.parentId })}
          {...drop.dropProps}
        >
          <Link to="/" search={{ folder: node.id }}>
            <Icon />
            <span>{node.name}</span>
          </Link>
        </SidebarMenuSubButton>
        <DropLine zone={drop.zone} />
        {hasChildren && (
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className={cn(iconButton, "left-1 transition-transform data-[state=open]:rotate-90")}
            >
              <ChevronRightIcon />
              <span className="sr-only">Toggle {node.name}</span>
            </button>
          </CollapsibleTrigger>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                iconButton,
                "right-1 opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 md:opacity-0 md:peer-hover/folder:opacity-100 md:hover:opacity-100",
              )}
            >
              <MoreHorizontalIcon />
              <span className="sr-only">Folder actions</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-fit"
            side={isMobile ? "bottom" : "right"}
            align={isMobile ? "end" : "start"}
          >
            <FolderActionsMenuItems
              folder={node}
              onNewSubfolder={() => {
                setOpen(true);
                dialog.openCreate(node.id, node.name);
              }}
              onRename={() => dialog.openRename(node.id, node.name)}
            />
          </DropdownMenuContent>
        </DropdownMenu>
        {hasChildren && (
          <CollapsibleContent>
            <SidebarMenuSub className="mr-0 ml-3 pr-0 pl-1.5">
              {node.children.map((child) => (
                <FolderTreeItem
                  key={child.id}
                  node={child}
                  siblings={idsOf(node.children)}
                  ctx={ctx}
                />
              ))}
              {papers.map((paper) => (
                <PaperTreeItem key={paper.id} paper={paper} siblings={idsOf(papers)} ctx={ctx} />
              ))}
            </SidebarMenuSub>
          </CollapsibleContent>
        )}
      </SidebarMenuSubItem>
    </Collapsible>
  );
}

function PaperTreeItem({
  paper,
  siblings,
  ctx,
}: {
  paper: PaperItem;
  siblings: string[];
  ctx: TreeContext;
}) {
  const { isMobile } = useSidebar();
  const drop = useTreeDropTarget(
    { kind: "paper", id: paper.id, parentId: paper.folderId },
    { folders: ctx.folders, siblings },
  );
  const Icon = isBusy(paper.status) ? Loader2Icon : paperIcon(paper);

  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton
        asChild
        isActive={ctx.activePaperId === paper.id}
        className="peer/paper pr-7 pl-6"
        {...dragSource({ kind: "paper", id: paper.id, folderId: paper.folderId })}
        {...drop.dropProps}
      >
        <Link
          to="/papers/$paperId"
          params={{ paperId: paper.id }}
          search={itemSearch(paper)}
          title={paper.title}
        >
          <Icon className={cn(isBusy(paper.status) && "animate-spin")} />
          <span>{paper.title}</span>
        </Link>
      </SidebarMenuSubButton>
      <DropLine zone={drop.zone} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              iconButton,
              "right-1 opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 md:opacity-0 md:peer-hover/paper:opacity-100 md:hover:opacity-100",
            )}
          >
            <MoreHorizontalIcon />
            <span className="sr-only">Paper actions</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="w-fit"
          side={isMobile ? "bottom" : "right"}
          align={isMobile ? "end" : "start"}
        >
          <PaperActionsMenuItems paper={paper} />
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuSubItem>
  );
}
