# Self-hosting Shuki

Shuki ships as a single Docker image that runs in three roles:

| Service   | Command   | Purpose                                                                  |
| --------- | --------- | ------------------------------------------------------------------------ |
| `migrate` | `migrate` | Applies database migrations, then exits                                  |
| `app`     | `server`  | Web app + API on port 3000                                               |
| `worker`  | `worker`  | Background jobs (can be scaled: `docker compose up -d --scale worker=2`) |

Plus PostgreSQL (with pgvector) and S3-compatible storage. Everything is defined in [`deploy/docker-compose.yml`](../deploy/docker-compose.yml).

## Quick start

```sh
cd deploy
cp .env.example .env
```

Fill in the required values in `.env` – generate each secret with `openssl rand -base64 32`:

- `BETTER_AUTH_SECRET` – signs sessions; changing it signs everyone out
- `POSTGRES_PASSWORD`
- `S3_SECRET_ACCESS_KEY` – used by the bundled storage and by Shuki

```sh
docker compose up -d
```

Open <http://localhost:3000>. The first account becomes the administrator. To close registration afterwards set `ALLOW_REGISTRATION=false` and run `docker compose up -d` again.

## Email

With `SMTP_URL` or `RESEND_API_KEY` set, new accounts confirm their email address before they can sign in, and the sign-in page offers a password reset. Without it, accounts work without confirmation and there is no password reset.

```env
SMTP_URL=smtps://username:password@smtp.example.com:465
MAIL_FROM=Shuki <noreply@example.com>
```

Use `smtps://` for port 465 and `smtp://` for 587 (STARTTLS). URL-encode special characters in the password (`@` becomes `%40`). Any provider with SMTP works, e.g. Resend, Postmark, Brevo or Amazon SES. Set up SPF and DKIM for the sender domain at your provider, otherwise the emails end up in spam. Accounts that existed before you configured email stay usable without confirmation.

## Reverse proxy and HTTPS

Set `APP_URL` to the public URL – it is used for auth cookies and origin checks:

```env
APP_URL=https://shuki.example.com
```

Example with [Caddy](https://caddyserver.com) (automatic HTTPS):

```caddyfile
shuki.example.com {
	reverse_proxy localhost:3000
}
```

Only the app's port needs to be reachable – file uploads and downloads are streamed through the app, so the storage service stays private.

## Storage

By default the compose file runs [RustFS](https://rustfs.com), a lightweight S3-compatible server. To use an external provider instead (AWS S3, Cloudflare R2, Backblaze B2, Hetzner Object Storage, …):

1. Set `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` and usually `S3_FORCE_PATH_STYLE=false` in `.env`.
2. Remove the `s3` service and the `s3` entries under `depends_on`.

Shuki creates the bucket on startup if it does not exist (your credentials need permission for that, or create it yourself).

## Backups

Back up both the database and the stored files:

```sh
# Database
docker compose exec -T postgres pg_dump -U shuki -Fc shuki > shuki-$(date +%F).dump

# Files (bundled storage volume)
docker run --rm -v shuki_s3-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/shuki-files-$(date +%F).tar.gz -C /data .
```

Restore the database with `pg_restore -U shuki -d shuki --clean`.

## Updates

```sh
docker compose pull
docker compose up -d
```

Migrations run automatically via the `migrate` service before the app and worker start. To pin a version set `SHUKI_IMAGE=ghcr.io/julian-schaefer/shuki:<version>` in `.env`.

To build the image from source instead: `docker compose build`.

## Railway

[Railway](https://railway.com) builds the image from your GitHub repository. One project holds four services:

1. **Postgres** – deploy the [pgvector template](https://railway.com/deploy/pgvector-1) (the default Postgres has no pgvector) and name the service `Postgres`.
2. **Bucket** – _Create → Bucket_. Its _Credentials_ tab has the S3 endpoint, bucket name, region and keys.
3. **app** – _Create → GitHub Repo_, then under _Settings → Config-as-code_ set the config file to `/deploy/railway/app.json`. It builds `docker/Dockerfile`, runs migrations as pre-deploy command and checks `/health`. Under _Networking_ generate a domain for port 3000.
4. **worker** – the same repo with config file `/deploy/railway/worker.json` (start command `shuki worker`, no domain).

Add these as _Shared Variables_ and share them with `app` and `worker`:

```env
DATABASE_URL=${{Postgres.DATABASE_URL}}
APP_URL=https://${{app.RAILWAY_PUBLIC_DOMAIN}}
BETTER_AUTH_SECRET=<openssl rand -base64 32>
S3_ENDPOINT=<bucket endpoint>
S3_BUCKET=<bucket name>
S3_REGION=<bucket region>
S3_ACCESS_KEY_ID=<bucket access key>
S3_SECRET_ACCESS_KEY=<bucket secret key>
S3_FORCE_PATH_STYLE=false
```

Set these only on the `app` service:

```env
RESEND_API_KEY=<Resend API key>
MAIL_FROM=Shuki <noreply@your-domain>
```

Railway's shared IPs use up OpenAlex's keyless budget quickly, so set `OPENALEX_API_KEY` for the paper graph. A local Ollama isn't reachable from Railway – point `AI_BASE_URL` at a hosted provider or leave it unset.

## AI features (optional)

The paper chat in the reading mode works with any OpenAI-compatible API (OpenAI, Ollama, LM Studio, vLLM, OpenRouter, …). The worker splits every paper into chunks, embeds them with `AI_EMBEDDING_MODEL` and stores them in pgvector; the chat answers with `AI_CHAT_MODEL` and cites the passages it used. When the title of an uploaded PDF can't be read from its layout, the worker also sends the first page to `AI_CHAT_MODEL` for title, authors and year.

Fully local with [Ollama](https://ollama.com) on the Docker host (`ollama pull nomic-embed-text` plus a chat model):

```env
AI_BASE_URL=http://host.docker.internal:11434/v1
AI_EMBEDDING_MODEL=nomic-embed-text
AI_CHAT_MODEL=qwen3:8b
```

On Linux, add `extra_hosts: ["host.docker.internal:host-gateway"]` to the `app` and `worker` services. With OpenAI set `AI_BASE_URL=https://api.openai.com/v1`, `AI_API_KEY` and e.g. `text-embedding-3-small` / `gpt-5-mini`.

Existing papers are indexed automatically when the worker starts; changing `AI_EMBEDDING_MODEL` re-indexes everything. Without `AI_BASE_URL` all AI features stay disabled.

## Paper graph

Every paper has a graph of the papers it cites, the papers citing it and related work, including papers that aren't in your library yet. The data comes from [OpenAlex](https://openalex.org), so opening a graph sends the paper's title, DOI or arXiv id to `api.openalex.org`. Set `DISCOVERY_ENABLED=false` to turn this off.

Without a key, OpenAlex grants a small shared daily budget per IP address, which is enough for personal use. For more, create a free key at [openalex.org/settings/api](https://openalex.org/settings/api) and set `OPENALEX_API_KEY`.

## Configuration reference

| Variable                                                           | Default                 | Description                                                                         |
| ------------------------------------------------------------------ | ----------------------- | ----------------------------------------------------------------------------------- |
| `APP_URL`                                                          | `http://localhost:3000` | Public URL of the instance                                                          |
| `PORT`                                                             | `3000`                  | Host port the app is published on                                                   |
| `BETTER_AUTH_SECRET`                                               | –                       | **Required.** At least 32 characters                                                |
| `ALLOW_REGISTRATION`                                               | `true`                  | Allow sign-ups after the first (admin) account                                      |
| `RESEND_API_KEY`                                                   | –                       | Optional Resend API key, sends email over HTTPS instead of SMTP                     |
| `SMTP_URL`                                                         | –                       | Optional SMTP server for email confirmation and password reset                      |
| `MAIL_FROM`                                                        | `Shuki <noreply@host>`  | Sender of the emails                                                                |
| `POSTGRES_PASSWORD`                                                | –                       | **Required.** Database password                                                     |
| `S3_ENDPOINT`                                                      | `http://s3:9000`        | S3 API endpoint                                                                     |
| `S3_REGION`                                                        | `us-east-1`             | S3 region                                                                           |
| `S3_BUCKET`                                                        | `shuki`                 | Bucket name                                                                         |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`                        | –                       | **Required.** S3 credentials                                                        |
| `S3_FORCE_PATH_STYLE`                                              | `true`                  | Path-style URLs (needed for most self-hosted S3 servers)                            |
| `MAX_UPLOAD_MB`                                                    | `100`                   | Maximum upload size                                                                 |
| `CLIPPER_ALLOW_PRIVATE_NETWORKS`                                   | `false`                 | Allow saving websites from private/internal networks (keep off on shared instances) |
| `WORKER_CONCURRENCY`                                               | `2`                     | Jobs processed in parallel per worker                                               |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_EMBEDDING_MODEL`, `AI_CHAT_MODEL` | –                       | Optional AI provider                                                                |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`  | –                       | Optional Langfuse tracing of the paper chat (sends prompts with paper excerpts)     |
| `DISCOVERY_ENABLED`                                                | `true`                  | Paper graph via OpenAlex                                                            |
| `OPENALEX_API_KEY`                                                 | –                       | Optional OpenAlex key for a larger daily budget                                     |
| `LOG_LEVEL`                                                        | `info`                  | `debug`, `info`, `warn`, `error`                                                    |
