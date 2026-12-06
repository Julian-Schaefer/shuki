import type { Ai } from "@shuki/ai";
import type { WorkerEnv } from "@shuki/config";
import type { Database } from "@shuki/db";
import type { PgBoss } from "@shuki/jobs";
import type { Storage } from "@shuki/storage";

export type WorkerContext = {
  env: WorkerEnv;
  db: Database;
  boss: PgBoss;
  storage: Storage;
  ai: Ai | null;
};
