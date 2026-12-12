import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { router } from "./init";
import { adminRouter } from "./routers/admin";
import { chatRouter } from "./routers/chat";
import { folderRouter } from "./routers/folder";
import { graphRouter } from "./routers/graph";
import { noteRouter } from "./routers/note";
import { paperRouter } from "./routers/paper";
import { scratchpadRouter } from "./routers/scratchpad";
import { systemRouter } from "./routers/system";
import { tagRouter } from "./routers/tag";

export const appRouter = router({
  system: systemRouter,
  folder: folderRouter,
  paper: paperRouter,
  note: noteRouter,
  scratchpad: scratchpadRouter,
  chat: chatRouter,
  graph: graphRouter,
  tag: tagRouter,
  admin: adminRouter,
});

export type AppRouter = typeof appRouter;
export type RouterInputs = inferRouterInputs<AppRouter>;
export type RouterOutputs = inferRouterOutputs<AppRouter>;
export type { ChatMessage, ChatSource } from "../chat-types";
