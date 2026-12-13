import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlignLeftIcon,
  BuildingIcon,
  CalendarIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleDotIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderIcon,
  GlobeIcon,
  HashIcon,
  type LucideIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  TagIcon,
  UsersIcon,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MoveToFolderSubmenu, useMovePapers } from "@/components/move-to-folder-menu";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { folderPath, foldersQuery } from "@/lib/folders";
import { isPage } from "@/lib/paper-kind";
import { type RouterOutputs, trpc } from "@/lib/trpc";
import { formatBytes } from "@/lib/upload";
import { useLocalStorage } from "@/lib/use-local-storage";
import { cn } from "@/lib/utils";

type Paper = RouterOutputs["paper"]["byId"];

export function PaperProperties({ paper }: { paper: Paper }) {
  const [view, setView] = useLocalStorage("shuki.paper.properties", "main", [
    "main",
    "all",
  ] as const);
  const folders = useQuery(foldersQuery());
  const move = useMovePapers();
  const path = folderPath(folders.data ?? [], paper.folderId);

  const status = (
    <Property key="status" icon={CircleDotIcon} label="Status">
      <StatusBadge status={paper.status} />
      {paper.error && <span className="ml-2 text-destructive">{paper.error}</span>}
    </Property>
  );
  // Status only needs attention while a paper is processing or failed.
  const statusIsNews = paper.status !== "ready" || Boolean(paper.error);

  const tags = (
    <Property key="tags" icon={TagIcon} label="Tags">
      <TagsField paperId={paper.id} tagIds={paper.tagIds} />
    </Property>
  );
  const folder = (
    <Property key="folder" icon={FolderIcon} label="Folder">
      <div className="flex items-center gap-1">
        {path.length ? (
          <Link
            to="/"
            search={{ folder: paper.folderId ?? undefined }}
            className="truncate hover:underline"
          >
            {path.map((f) => f.name).join(" / ")}
          </Link>
        ) : (
          <span className="text-muted-foreground">Library root</span>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-xs" variant="ghost">
              <MoreHorizontalIcon />
              <span className="sr-only">Move paper</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-fit">
            <MoveToFolderSubmenu
              currentFolderId={paper.folderId}
              onSelect={(folderId) => move.mutate({ ids: [paper.id], folderId })}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </Property>
  );

  const main = [
    statusIsNews && status,
    <Property key="authors" icon={UsersIcon} label="Authors">
      <Empty value={paper.authors.map((a) => a.name).join(", ")} />
    </Property>,
    <Property key="year" icon={CalendarIcon} label="Year">
      <Empty value={paper.year?.toString()} />
    </Property>,
    tags,
  ].filter(Boolean);

  const more = [
    !statusIsNews && status,
    folder,
    <Property key="source" icon={GlobeIcon} label="Source">
      {paper.url ? (
        <a
          href={paper.url}
          target="_blank"
          rel="noreferrer"
          className="block truncate hover:underline"
        >
          {paper.url}
        </a>
      ) : (
        <span className="text-muted-foreground">{paper.sourceType}</span>
      )}
    </Property>,
    paper.files.length > 0 && (
      <Property key="files" icon={PaperclipIcon} label="Files">
        {paper.files.map((file) => (
          <div key={file.id} className="flex min-w-0 items-center gap-1">
            <span className="truncate">{file.fileName}</span>
            <span className="shrink-0 text-muted-foreground">· {formatBytes(file.size)}</span>
            <Button size="icon-xs" variant="ghost" asChild>
              <a href={`/api/files/${file.id}`} target="_blank" rel="noreferrer" title="Open">
                <ExternalLinkIcon />
              </a>
            </Button>
            <Button size="icon-xs" variant="ghost" asChild>
              <a href={`/api/files/${file.id}?download=1`} title="Download">
                <DownloadIcon />
              </a>
            </Button>
          </div>
        ))}
      </Property>
    ),
    paper.venue && (
      <Property key="venue" icon={BuildingIcon} label="Site / venue">
        {paper.venue}
      </Property>
    ),
    <Property key="doi" icon={HashIcon} label="DOI">
      {paper.doi ? (
        <a
          href={`https://doi.org/${paper.doi}`}
          target="_blank"
          rel="noreferrer"
          className="hover:underline"
        >
          {paper.doi}
        </a>
      ) : (
        <Empty />
      )}
    </Property>,
    paper.abstract && (
      <Property key="abstract" icon={AlignLeftIcon} label="Abstract">
        <Abstract text={paper.abstract} />
      </Property>
    ),
  ].filter(Boolean);

  if (isPage(paper)) {
    return (
      <section className="text-sm">
        <dl className="flex flex-col">
          {folder}
          {tags}
        </dl>
      </section>
    );
  }

  const showAll = view === "all";
  return (
    <section className="text-sm">
      <dl className="flex flex-col">
        {main}
        {showAll && more}
      </dl>
      <button
        type="button"
        onClick={() => setView(showAll ? "main" : "all")}
        className="-ml-1.5 mt-1 flex cursor-pointer items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-expanded={showAll}
      >
        <ChevronDownIcon className={cn("size-3.5 transition-transform", showAll && "rotate-180")} />
        {showAll
          ? "Show less"
          : `${more.length} more ${more.length === 1 ? "property" : "properties"}`}
      </button>
    </section>
  );
}

function Property({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] items-start gap-2 rounded-sm py-1 break-words">
      <dt className="flex h-6 items-center gap-2 text-muted-foreground">
        <Icon className="size-3.5 shrink-0" />
        {label}
      </dt>
      <dd className="flex min-h-6 flex-col justify-center">{children}</dd>
    </div>
  );
}

const Empty = ({ value }: { value?: string }) =>
  value ? value : <span className="text-muted-foreground/60">Empty</span>;

function Abstract({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div>
      <p className={cn("leading-relaxed text-muted-foreground", !expanded && "line-clamp-3")}>
        {text}
      </p>
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="cursor-pointer text-xs text-muted-foreground hover:text-foreground"
      >
        {expanded ? "Show less" : "Show more"}
      </button>
    </div>
  );
}

function TagsField({ paperId, tagIds }: { paperId: string; tagIds: string[] }) {
  const queryClient = useQueryClient();
  const tags = useQuery(trpc.tag.list.queryOptions());
  const setTags = useMutation(
    trpc.paper.setTags.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() }),
      onError: (error) => toast.error(error.message),
    }),
  );
  const selected = new Set(tagIds);

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setTags.mutate({ id: paperId, tagIds: [...next] });
  }

  if (tags.data?.length === 0) {
    return (
      <span className="text-muted-foreground/60">Create tags in the sidebar to label papers.</span>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {tags.data?.map((t) => {
        const active = selected.has(t.id);
        return (
          <Badge key={t.id} variant={active ? "default" : "outline"} asChild>
            <button
              type="button"
              aria-pressed={active}
              disabled={setTags.isPending}
              onClick={() => toggle(t.id)}
              className="cursor-pointer"
            >
              {active && <CheckIcon />}
              {t.name}
            </button>
          </Badge>
        );
      })}
    </div>
  );
}
