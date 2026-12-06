import { createAi } from "@shuki/ai";
import { loadEnv, workerEnvSchema } from "@shuki/config";
import { createDb } from "@shuki/db";
import { createBoss, ensureQueues, registerWorker } from "@shuki/jobs";
import { Storage } from "@shuki/storage";
import type { WorkerContext } from "./context";
import { createClipUrlHandler } from "./handlers/paper-clip-url";
import { backfillImages, createImagesHandler } from "./handlers/paper-images";
import { backfillIndex, createIndexHandler } from "./handlers/paper-index";
import { createPaperProcessHandler } from "./handlers/paper-process";
import { backfillThumbnails, createThumbnailHandler } from "./handlers/paper-thumbnail";

const env = loadEnv(workerEnvSchema);

const context: WorkerContext = {
  env,
  db: createDb(env.DATABASE_URL, { max: env.WORKER_CONCURRENCY + 2 }),
  boss: createBoss({
    databaseUrl: env.DATABASE_URL,
    applicationName: "shuki-worker",
    maintenance: true,
  }),
  storage: new Storage(env),
  ai: createAi(env),
};

context.boss.on("error", (error) => console.error("[pg-boss]", error));

await context.storage.ensureBucket();
await context.boss.start();
await ensureQueues(context.boss);

const concurrency = env.WORKER_CONCURRENCY;
await registerWorker(context.boss, "paper.process", createPaperProcessHandler(context), {
  concurrency,
});

await registerWorker(context.boss, "paper.clip-url", createClipUrlHandler(context), {
  concurrency,
});

await registerWorker(context.boss, "paper.thumbnail", createThumbnailHandler(context), {
  concurrency,
});
await registerWorker(context.boss, "paper.index", createIndexHandler(context), {
  // Embedding is the heavy part – keep it serial so a local model is not overloaded.
  concurrency: 1,
});
await registerWorker(context.boss, "paper.images", createImagesHandler(context), { concurrency });
await backfillThumbnails(context);
await backfillImages(context);
await backfillIndex(context);

console.log(`Shuki worker started (concurrency ${concurrency}, AI ${context.ai ? "on" : "off"})`);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, finishing active jobs…`);
  await context.boss.stop({ graceful: true, timeout: 30_000 });
  await context.db.$client.end();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
