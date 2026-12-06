import { and, type Database, eq, file, inArray, ne, or, paper, paperContent } from "@shuki/db";
import {
  arxivDoi,
  bestMatch,
  findArxivId,
  type OpenAlex,
  OpenAlexError,
  summarize,
  type Work,
} from "@shuki/scholar";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../init";
import { assertFolderOwned } from "./folder";
import { enqueueProcessing } from "./paper";

const workId = z
  .string()
  .regex(/^W\d+$/i)
  .transform((id) => id.toUpperCase());

const discovery = protectedProcedure.use(({ ctx, next }) => {
  if (!ctx.openalex) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Discovery is disabled on this server",
    });
  }
  return next({ ctx: { openalex: ctx.openalex } });
});

async function fromOpenAlex<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof OpenAlexError && error.status === 429) {
      throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: error.message });
    }
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: "Could not reach OpenAlex, try again later",
      cause: error,
    });
  }
}

async function ownedPaper(db: Database, userId: string, id: string) {
  const found = await db.query.paper.findFirst({
    where: and(eq(paper.id, id), eq(paper.userId, userId)),
  });
  if (!found) throw new TRPCError({ code: "NOT_FOUND" });
  return found;
}

type Paper = Awaited<ReturnType<typeof ownedPaper>>;

/** Links the paper to `work` and fills metadata the paper doesn't have yet. */
async function linkWork(db: Database, current: Paper, work: Work) {
  // A web article about a paper isn't the paper, so it keeps its own metadata.
  if (current.sourceType === "url" && !findArxivId(current.url)) {
    await db.update(paper).set({ openalexId: work.id }).where(eq(paper.id, current.id));
    return;
  }
  // DOI and arXiv id are unique per user – skip them if another paper already has them.
  const taken = async (column: typeof paper.doi | typeof paper.arxivId, value: string | null) =>
    Boolean(
      value &&
        (await db.query.paper.findFirst({
          where: and(eq(paper.userId, current.userId), eq(column, value), ne(paper.id, current.id)),
          columns: { id: true },
        })),
    );
  const files = await db
    .select({ name: file.fileName })
    .from(file)
    .where(eq(file.paperId, current.id));
  // Uploads are titled after their file name until we know better.
  const placeholderTitle =
    findArxivId(current.title) !== null ||
    files.some((f) => f.name.replace(/\.pdf$/i, "") === current.title);

  await db
    .update(paper)
    .set({
      openalexId: work.id,
      title: placeholderTitle ? work.title : undefined,
      authors: current.authors.length ? undefined : work.authors.map((name) => ({ name })),
      year: current.year ?? work.year,
      venue: current.venue ?? work.venue,
      abstract: current.abstract ?? work.abstract,
      doi: current.doi ?? ((await taken(paper.doi, work.doi)) ? undefined : work.doi),
      arxivId:
        current.arxivId ?? ((await taken(paper.arxivId, work.arxivId)) ? undefined : work.arxivId),
    })
    .where(eq(paper.id, current.id));
}

async function findWork(openalex: OpenAlex, current: Paper) {
  const arxivId = current.arxivId ?? findArxivId(current.url) ?? findArxivId(current.title);
  const doi = current.doi ?? (arxivId ? arxivDoi(arxivId) : null);
  const byId = doi ? await openalex.work(doi) : null;
  if (byId) return { work: byId, candidates: [] };
  const candidates = await openalex.search(current.title);
  return { work: bestMatch(current.title, candidates), candidates };
}

export const graphRouter = router({
  resolve: discovery.input(z.object({ paperId: z.uuid() })).query(async ({ ctx, input }) => {
    const current = await ownedPaper(ctx.db, ctx.user.id, input.paperId);
    if (current.openalexId) return { status: "matched" as const, workId: current.openalexId };
    const { work, candidates } = await fromOpenAlex(() => findWork(ctx.openalex, current));
    if (!work) return { status: "candidates" as const, candidates: candidates.map(summarize) };
    await linkWork(ctx.db, current, work);
    return { status: "matched" as const, workId: work.id };
  }),

  /** Manual match (`null` unlinks). */
  match: discovery
    .input(z.object({ paperId: z.uuid(), workId: workId.nullable() }))
    .mutation(async ({ ctx, input }) => {
      const current = await ownedPaper(ctx.db, ctx.user.id, input.paperId);
      if (!input.workId) {
        await ctx.db.update(paper).set({ openalexId: null }).where(eq(paper.id, current.id));
        return;
      }
      const id = input.workId;
      const work = await fromOpenAlex(() => ctx.openalex.work(id));
      if (!work) throw new TRPCError({ code: "NOT_FOUND", message: "Work not found" });
      await linkWork(ctx.db, current, work);
    }),

  search: discovery
    .input(z.object({ query: z.string().trim().min(2).max(500) }))
    .query(async ({ ctx, input }) =>
      (await fromOpenAlex(() => ctx.openalex.search(input.query))).map(summarize),
    ),

  neighborhood: discovery.input(z.object({ workId })).query(async ({ ctx, input }) => {
    const graph = await fromOpenAlex(() => ctx.openalex.neighborhood(input.workId));
    if (!graph) throw new TRPCError({ code: "NOT_FOUND", message: "Work not found" });

    const works = [graph.center, ...graph.nodes];
    const dois = works.flatMap((w) => (w.doi ? [w.doi] : []));
    const owned = await ctx.db
      .select({ id: paper.id, openalexId: paper.openalexId, doi: paper.doi })
      .from(paper)
      .where(
        and(
          eq(paper.userId, ctx.user.id),
          or(
            inArray(
              paper.openalexId,
              works.map((w) => w.id),
            ),
            dois.length ? inArray(paper.doi, dois) : undefined,
          ),
        ),
      );
    const libraryPaperId = (work: { id: string; doi: string | null }) =>
      owned.find((p) => p.openalexId === work.id || (work.doi && p.doi === work.doi))?.id ?? null;

    return {
      center: { ...graph.center, libraryPaperId: libraryPaperId(graph.center) },
      nodes: graph.nodes.map((node) => ({ ...node, libraryPaperId: libraryPaperId(node) })),
      edges: graph.edges,
    };
  }),

  /** Downloads the open-access PDF when there is one, otherwise saves the metadata only. */
  addToLibrary: discovery
    .input(z.object({ workId, folderId: z.uuid().nullable().default(null) }))
    .mutation(async ({ ctx, input }) => {
      if (input.folderId) await assertFolderOwned(ctx.db, ctx.user.id, input.folderId);
      const id = input.workId;
      const work = await fromOpenAlex(() => ctx.openalex.work(id));
      if (!work) throw new TRPCError({ code: "NOT_FOUND", message: "Work not found" });

      const existing = await ctx.db.query.paper.findFirst({
        where: and(
          eq(paper.userId, ctx.user.id),
          or(
            eq(paper.openalexId, work.id),
            work.doi ? eq(paper.doi, work.doi) : undefined,
            work.arxivId ? eq(paper.arxivId, work.arxivId) : undefined,
          ),
        ),
        columns: { id: true },
      });
      if (existing) return { id: existing.id, created: false };

      const created = await ctx.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(paper)
          .values({
            userId: ctx.user.id,
            folderId: input.folderId,
            openalexId: work.id,
            title: work.title,
            authors: work.authors.map((name) => ({ name })),
            year: work.year,
            venue: work.venue,
            doi: work.doi,
            arxivId: work.arxivId,
            abstract: work.abstract,
            url: work.pdfUrl ?? work.landingUrl,
            sourceType: work.pdfUrl ? "url" : "manual",
          })
          .returning({ id: paper.id, sourceType: paper.sourceType });
        if (!row) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        // Lets search and the paper chat work on the abstract until there's a full text.
        if (!work.pdfUrl && work.abstract) {
          await tx.insert(paperContent).values({ paperId: row.id, content: work.abstract });
        }
        return row;
      });
      await enqueueProcessing(ctx.boss, created);
      return { id: created.id, created: true };
    }),
});
