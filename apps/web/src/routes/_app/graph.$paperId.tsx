import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeftIcon, Link2Icon, Loader2Icon, SearchIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { formatAuthors, GraphNodePanel, relationDot } from "@/components/graph-node-panel";
import { PageHeader } from "@/components/page-header";
import { type GraphNode, PaperGraph, type Relation } from "@/components/paper-graph";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type RouterOutputs, trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/graph/$paperId")({
  // `work` = OpenAlex work the graph is centered on after exploring away from the paper.
  validateSearch: z.object({
    work: z
      .string()
      .regex(/^W\d+$/)
      .optional(),
  }),
  component: GraphPage,
});

const relations: { value: Relation; label: string }[] = [
  { value: "reference", label: "References" },
  { value: "citation", label: "Cited by" },
  { value: "related", label: "Related" },
];

function GraphPage() {
  const { paperId } = Route.useParams();
  const { work } = Route.useSearch();
  const navigate = Route.useNavigate();
  const info = useQuery(trpc.system.info.queryOptions());
  const paper = useQuery(trpc.paper.byId.queryOptions({ id: paperId }));
  const enabled = info.data?.features.discovery === true;

  const resolve = useQuery({
    ...trpc.graph.resolve.queryOptions({ paperId }),
    enabled: enabled && !work,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const queryClient = useQueryClient();
  // Linking can fill in the paper's title and metadata.
  useEffect(() => {
    if (resolve.dataUpdatedAt) {
      void queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() });
    }
  }, [resolve.dataUpdatedAt, queryClient]);
  const [relinking, setRelinking] = useState(false);
  const centerId = work ?? (resolve.data?.status === "matched" ? resolve.data.workId : undefined);

  const graph = useQuery({
    ...trpc.graph.neighborhood.queryOptions({ workId: centerId ?? "" }),
    enabled: enabled && Boolean(centerId) && !relinking,
    staleTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<Relation>>(new Set());

  const explore = (node: GraphNode) => {
    setSelectedId(null);
    void navigate({ search: (prev) => ({ ...prev, work: node.id }) });
  };

  const title = paper.data?.title ?? "…";
  const header = (
    <PageHeader
      breadcrumbs={[
        { label: "Library", link: { to: "/" } },
        { label: title, link: { to: "/papers/$paperId", params: { paperId } } },
        { label: "Graph" },
      ]}
      actions={
        work ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate({ search: (prev) => ({ ...prev, work: undefined }) })}
          >
            <ArrowLeftIcon /> <span className="hidden @xl/main:inline">Back to paper</span>
          </Button>
        ) : (
          resolve.data?.status === "matched" &&
          !relinking && (
            <Button size="sm" variant="ghost" onClick={() => setRelinking(true)}>
              <Link2Icon /> <span className="hidden @xl/main:inline">Wrong match?</span>
            </Button>
          )
        )
      }
    />
  );

  let body: ReactNode;
  if (info.isPending || paper.isPending) body = <Status loading>Loading…</Status>;
  else if (!enabled) {
    body = (
      <Status>
        Discovery is disabled on this server. Set <code>DISCOVERY_ENABLED=true</code> to explore
        related papers via OpenAlex.
      </Status>
    );
  } else if (paper.isError) body = <Status>{paper.error.message}</Status>;
  else if (relinking || resolve.data?.status === "candidates") {
    body = (
      <MatchPicker
        paperId={paperId}
        title={paper.data.title}
        candidates={
          relinking
            ? undefined
            : resolve.data?.status === "candidates"
              ? resolve.data.candidates
              : undefined
        }
        onDone={() => setRelinking(false)}
        onCancel={relinking ? () => setRelinking(false) : undefined}
      />
    );
  } else if (resolve.isError) body = <Status>{resolve.error.message}</Status>;
  else if (graph.isError) body = <Status>{graph.error.message}</Status>;
  else if (!graph.data) body = <Status loading>Looking up related papers on OpenAlex…</Status>;
  else {
    const data = graph.data;
    const nodes: GraphNode[] = [{ ...data.center, relation: "center" }, ...data.nodes];
    const selected = nodes.find((n) => n.id === selectedId) ?? nodes[0];
    const counts = Object.fromEntries(
      relations.map((r) => [r.value, data.nodes.filter((n) => n.relation === r.value).length]),
    );
    body = (
      <div className="flex min-h-0 flex-1 border-t">
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <PaperGraph
            data={data}
            hidden={hidden}
            selectedId={selected?.id ?? null}
            onSelect={(node) => setSelectedId(node.id)}
            onExplore={explore}
          />
          <div className="absolute top-3 left-3 flex flex-col gap-2 rounded-lg border bg-background/90 p-2 text-xs shadow-sm backdrop-blur">
            {relations.map((r) => {
              const off = hidden.has(r.value);
              return (
                <button
                  key={r.value}
                  type="button"
                  aria-pressed={!off}
                  onClick={() => {
                    const next = new Set(hidden);
                    if (off) next.delete(r.value);
                    else next.add(r.value);
                    setHidden(next);
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-muted",
                    off && "opacity-40",
                  )}
                >
                  <span className={cn("size-2.5 rounded-full", relationDot[r.value])} />
                  {r.label}
                  <span className="ml-auto pl-3 text-muted-foreground tabular-nums">
                    {counts[r.value]}
                  </span>
                </button>
              );
            })}
            <span className="flex items-center gap-2 px-1.5 text-muted-foreground">
              <span className="size-2.5 rounded-full ring-1 ring-foreground ring-offset-1 ring-offset-background" />
              In your library
            </span>
          </div>
          <p className="pointer-events-none absolute bottom-3 left-3 text-xs text-muted-foreground">
            Click to inspect · double-click to explore from a paper
          </p>
          {graph.isFetching && (
            <Loader2Icon className="absolute top-3 right-3 size-4 animate-spin text-muted-foreground" />
          )}
        </div>
        {selected && (
          <aside className="hidden w-80 shrink-0 overflow-y-auto border-l md:block">
            <GraphNodePanel
              key={selected.id}
              node={selected}
              folderId={paper.data.folderId}
              onExplore={explore}
            />
          </aside>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header}
      {body}
    </div>
  );
}

function Status({ children, loading }: { children: ReactNode; loading?: boolean }) {
  return (
    <div className="flex flex-1 items-center justify-center gap-2 p-8 text-center text-sm text-muted-foreground">
      {loading && <Loader2Icon className="size-4 animate-spin" />}
      <span className="max-w-md">{children}</span>
    </div>
  );
}

function MatchPicker({
  paperId,
  title,
  candidates,
  onDone,
  onCancel,
}: {
  paperId: string;
  title: string;
  candidates: RouterOutputs["graph"]["search"] | undefined;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState(title);
  const [submitted, setSubmitted] = useState<string | null>(candidates ? null : title);
  const search = useQuery({
    ...trpc.graph.search.queryOptions({ query: submitted ?? "" }),
    enabled: Boolean(submitted && submitted.length >= 2),
    retry: false,
  });
  const match = useMutation(
    trpc.graph.match.mutationOptions({
      onSuccess: async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: trpc.graph.resolve.queryKey({ paperId }) }),
          queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() }),
        ]);
        onDone();
      },
      onError: (error) => toast.error(error.message),
    }),
  );
  const results = submitted ? search.data : candidates;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (query.trim() === submitted) void search.refetch();
    else setSubmitted(query.trim());
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-base font-semibold">Find this paper on OpenAlex</h2>
        <p className="text-sm text-muted-foreground">
          {onCancel
            ? "Pick the work this paper should be linked to."
            : "We couldn't match this paper automatically. Pick the right work to see its graph."}
        </p>
      </div>
      <form onSubmit={submit} className="flex gap-2">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Title, DOI or keywords"
        />
        <Button type="submit" variant="outline">
          <SearchIcon /> Search
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </form>
      {search.isFetching ? (
        <Status loading>Searching…</Status>
      ) : search.isError ? (
        <Status>{search.error.message}</Status>
      ) : !results?.length ? (
        <Status>No matching works found. Try a different search.</Status>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {results.map((work) => (
            <li key={work.id} className="flex items-start gap-3 p-3">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium">{work.title}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {[formatAuthors(work.authors, 3), work.year, work.venue]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="text-xs text-muted-foreground">
                  {work.citedBy.toLocaleString()} citations
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={match.isPending}
                onClick={() => match.mutate({ paperId, workId: work.id })}
              >
                Link
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
