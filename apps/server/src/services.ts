import { type Ai, createAi } from "@shuki/ai";
import { loadEnv, type ServerEnv, serverEnvSchema } from "@shuki/config";
import { createDb, type Database } from "@shuki/db";
import { createBoss, type PgBoss } from "@shuki/jobs";
import { createOpenAlex, type OpenAlex } from "@shuki/scholar";
import { Storage } from "@shuki/storage";

export type Services = {
  env: ServerEnv;
  db: Database;
  boss: PgBoss;
  storage: Storage;
  ai: Ai | null;
  openalex: OpenAlex | null;
};

export function createServices(): Services {
  const env = loadEnv(serverEnvSchema);
  return {
    env,
    db: createDb(env.DATABASE_URL),
    boss: createBoss({
      databaseUrl: env.DATABASE_URL,
      applicationName: "shuki-server",
      maintenance: false,
      max: 3,
    }),
    storage: new Storage(env),
    ai: createAi(env),
    openalex: env.DISCOVERY_ENABLED ? createOpenAlex({ apiKey: env.OPENALEX_API_KEY }) : null,
  };
}
