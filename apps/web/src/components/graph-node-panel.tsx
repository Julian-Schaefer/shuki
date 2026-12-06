import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  BookOpenIcon,
  ExternalLinkIcon,
  FileTextIcon,
  Loader2Icon,
  PlusIcon,
  WaypointsIcon,
} from "lucide-react";
import { toast } from "sonner";
import type { GraphNode } from "@/components/paper-graph";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

export const relationLabel: Record<GraphNode["relation"], string> = {
  center: "Current paper",
  reference: "Cited by the current paper",
  citation: "Cites the current paper",
  related: "Related",
};

export const relationDot: Record<GraphNode["relation"], string> = {
  center: "bg-primary",
  reference: "bg-graph-reference",
  citation: "bg-graph-citation",
  related: "bg-graph-related",
};

export const formatAuthors = (authors: string[], max = 6) =>
  authors.length > max ? `${authors.slice(0, max).join(", ")} et al.` : authors.join(", ");

export function GraphNodePanel({
  node,
  folderId,
  onExplore,
}: {
  node: GraphNode;
  folderId: string | null;
  onExplore: (node: GraphNode) => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const add = useMutation(
    trpc.graph.addToLibrary.mutationOptions({
      onSuccess: async ({ id, created }) => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: trpc.graph.neighborhood.pathKey() }),
          queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() }),
        ]);
        const open = {
          label: "Open",
          onClick: () => navigate({ to: "/papers/$paperId", params: { paperId: id } }),
        };
        if (created) toast.success("Added to your library", { action: open });
        else toast.info("Already in your library", { action: open });
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  const meta = [node.year, node.venue].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-2">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className={cn("size-2 rounded-full", relationDot[node.relation])} />
          {relationLabel[node.relation]}
        </span>
        <h2 className="font-heading text-base leading-snug font-semibold">{node.title}</h2>
        {node.authors.length > 0 && (
          <p className="text-sm text-muted-foreground">{formatAuthors(node.authors)}</p>
        )}
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {meta && <span>{meta}</span>}
          <Badge variant="secondary">{node.citedBy.toLocaleString()} citations</Badge>
          {node.libraryPaperId && <Badge variant="outline">In library</Badge>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {node.relation !== "center" && (
          <Button size="sm" onClick={() => onExplore(node)}>
            <WaypointsIcon /> Explore from here
          </Button>
        )}
        {node.libraryPaperId ? (
          <Button size="sm" variant="outline" asChild>
            <Link to="/papers/$paperId" params={{ paperId: node.libraryPaperId }}>
              <BookOpenIcon /> Open in library
            </Link>
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={add.isPending}
            onClick={() => add.mutate({ workId: node.id, folderId })}
            title={
              node.pdfUrl
                ? "Downloads the open-access PDF"
                : "No open-access PDF, saves the metadata"
            }
          >
            {add.isPending ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
            Add to library
          </Button>
        )}
      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <ExternalLink href={`https://openalex.org/works/${node.id}`}>OpenAlex</ExternalLink>
        {node.doi && <ExternalLink href={`https://doi.org/${node.doi}`}>DOI</ExternalLink>}
        {node.pdfUrl && (
          <ExternalLink href={node.pdfUrl}>
            <FileTextIcon className="size-3" /> PDF
          </ExternalLink>
        )}
      </div>

      <p className="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
        {node.abstract ?? "No abstract available."}
      </p>
    </div>
  );
}

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline"
    >
      {children}
      <ExternalLinkIcon className="size-3" />
    </a>
  );
}
