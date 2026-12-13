import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, linkOptions, useNavigate } from "@tanstack/react-router";
import {
  BookOpenIcon,
  MoreHorizontalIcon,
  PanelRightIcon,
  RotateCwIcon,
  Trash2Icon,
  WaypointsIcon,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/confirm-dialog";
import { type Crumb, PageHeader } from "@/components/page-header";
import { PageTitle } from "@/components/page-title";
import { confirmPaperDelete, leaveDeletedPaper } from "@/components/paper-actions";
import { PaperProperties } from "@/components/paper-properties";
import type { SaveStatus } from "@/components/scratchpad-editor";
import { isBusy } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { folderPath, foldersQuery } from "@/lib/folders";
import { isPage } from "@/lib/paper-kind";
import { usePreview } from "@/lib/preview";
import { trpc } from "@/lib/trpc";

// The editor is large – only load it on the paper page.
const ScratchpadEditor = lazy(() => import("@/components/scratchpad-editor"));

export const Route = createFileRoute("/_app/papers/$paperId")({
  component: PaperPage,
});

function PaperPage() {
  const { paperId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const paper = useQuery({
    ...trpc.paper.byId.queryOptions({ id: paperId }),
    refetchInterval: (query) =>
      query.state.data && isBusy(query.state.data.status) ? 2000 : false,
  });

  const folders = useQuery(foldersQuery());
  const preview = usePreview();
  const confirm = useConfirm();
  const [saved, setSaved] = useState<{ paperId: string; status: SaveStatus }>();

  // Opens the preview once per paper; closing it is respected until the next paper.
  const previewOpenedFor = useRef<string | null>(null);
  const loaded = paper.data?.id === paperId ? paper.data : undefined;
  useEffect(() => {
    if (!loaded || previewOpenedFor.current === paperId) return;
    previewOpenedFor.current = paperId;
    if (!isPage(loaded) && !preview.previewId) void preview.open(paperId, { replace: true });
  }, [paperId, loaded, preview]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: trpc.paper.pathKey() });

  const reprocess = useMutation(
    trpc.paper.reprocess.mutationOptions({
      onSuccess: invalidate,
      onError: (error) => toast.error(error.message),
    }),
  );
  const remove = useMutation(
    trpc.paper.delete.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast.success(paper.data && isPage(paper.data) ? "Page deleted" : "Paper deleted");
        await leaveDeletedPaper(navigate, paperId);
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  if (paper.isPending) {
    return (
      <>
        <PageHeader breadcrumbs={[{ label: "Library", link: { to: "/" } }, { label: "…" }]} />
        <div className="p-4 pt-0">
          <Skeleton className="h-40 w-full" />
        </div>
      </>
    );
  }
  if (paper.isError) {
    return (
      <>
        <PageHeader breadcrumbs={[{ label: "Library", link: { to: "/" } }, { label: "Paper" }]} />
        <p className="p-4 pt-0 text-sm text-muted-foreground">{paper.error.message}</p>
      </>
    );
  }

  const data = paper.data;
  const page = isPage(data);
  const path = folderPath(folders.data ?? [], data.folderId);
  const breadcrumbs: Crumb[] = [
    { label: "Library", link: { to: "/" } },
    ...path.map(
      (f): Crumb => ({ label: f.name, link: linkOptions({ to: "/", search: { folder: f.id } }) }),
    ),
    { label: data.title },
  ];
  return (
    <>
      <PageHeader
        breadcrumbs={breadcrumbs}
        actions={
          <>
            {!page && (
              <>
                <Button size="sm" asChild>
                  <Link to="/read/$paperId" params={{ paperId: data.id }}>
                    <BookOpenIcon /> <span className="hidden @xl/main:inline">Read</span>
                  </Link>
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <Link to="/graph/$paperId" params={{ paperId: data.id }}>
                    <WaypointsIcon /> <span className="hidden @xl/main:inline">Graph</span>
                  </Link>
                </Button>
                <Button
                  size="sm"
                  variant={preview.previewId === data.id ? "secondary" : "outline"}
                  onClick={() =>
                    preview.previewId === data.id ? preview.close() : preview.open(data.id)
                  }
                >
                  <PanelRightIcon /> <span className="hidden @xl/main:inline">Preview</span>
                </Button>
              </>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="outline" title="More actions">
                  <MoreHorizontalIcon />
                  <span className="sr-only">More actions</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-fit">
                {!page && (
                  <>
                    <DropdownMenuItem
                      disabled={reprocess.isPending || isBusy(data.status)}
                      onSelect={() => reprocess.mutate({ id: data.id })}
                    >
                      <RotateCwIcon /> Reprocess
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem
                  variant="destructive"
                  disabled={remove.isPending}
                  onSelect={async () => {
                    if (await confirmPaperDelete(confirm, data)) {
                      remove.mutate({ id: data.id });
                    }
                  }}
                >
                  <Trash2Icon /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 pt-4 pb-24 @xl/main:px-14">
        <PageTitle key={data.id} paperId={data.id} title={data.title} />
        <PaperProperties paper={data} />
        <div className="flex h-4 items-center gap-3">
          <Separator className="flex-1" />
          {saved?.paperId === data.id && saved.status !== "idle" && (
            <span className="text-xs text-muted-foreground">
              {saved.status === "saving" ? "Saving…" : "Saved"}
            </span>
          )}
        </div>
        <Suspense fallback={<Skeleton className="h-32 w-full" />}>
          <ScratchpadEditor
            key={data.id}
            paperId={data.id}
            onStatusChange={(status) => setSaved({ paperId: data.id, status })}
          />
        </Suspense>
      </div>
    </>
  );
}
