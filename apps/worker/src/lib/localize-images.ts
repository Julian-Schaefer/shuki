import { createHash } from "node:crypto";
import { storageKeys } from "@shuki/storage";
import { parseHTML } from "linkedom";
import type { WorkerContext } from "../context";
import { fetchImage } from "./fetch-page";

const MAX_IMAGES = 40;
const MAX_TOTAL_BYTES = 40 * 1024 * 1024;
const CONCURRENCY = 4;

export const imageId = (url: string) => createHash("sha256").update(url).digest("hex").slice(0, 32);

export const imageRoute = (paperId: string, id: string) => `/api/papers/${paperId}/images/${id}`;

/** Remote images in a clipped article are stored so reading never contacts the original site. */
export async function localizeImages(
  ctx: WorkerContext,
  { userId, paperId, html }: { userId: string; paperId: string; html: string },
): Promise<string> {
  if (!/<img\b/i.test(html)) return html;

  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  for (const source of [...document.querySelectorAll("source")]) source.remove();

  const targets: {
    img: { remove(): void; setAttribute(n: string, v: string): void };
    url: string;
  }[] = [];
  for (const img of [...document.querySelectorAll("img")]) {
    const srcset = img.getAttribute("srcset");
    img.removeAttribute("srcset");
    const fromSrcset = srcset
      ?.split(",")
      .map((candidate: string) => candidate.trim().split(/\s+/)[0])
      .filter(Boolean)
      .at(-1);
    const url = img.getAttribute("src") || fromSrcset;
    if (url?.startsWith("data:")) {
      img.setAttribute("src", url);
    } else if (url && /^https?:\/\//i.test(url)) {
      targets.push({ img, url });
    } else {
      img.remove();
    }
  }

  const urls = [...new Set(targets.map((t) => t.url))].slice(0, MAX_IMAGES);
  const stored = new Map<string, string>();
  let totalBytes = 0;
  const pending = [...urls];

  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let url = pending.shift(); url; url = pending.shift()) {
        if (totalBytes >= MAX_TOTAL_BYTES) return;
        try {
          const image = await fetchImage(url, {
            allowPrivateNetworks: ctx.env.CLIPPER_ALLOW_PRIVATE_NETWORKS,
          });
          totalBytes += image.body.byteLength;
          const id = imageId(url);
          await ctx.storage.put({
            key: storageKeys.paperImage(userId, paperId, id),
            body: image.body,
            contentType: image.contentType,
          });
          stored.set(url, id);
        } catch (error) {
          console.warn(
            `[images] paper ${paperId}: skipped ${url.slice(0, 120)} (${error instanceof Error ? error.message : String(error)})`,
          );
        }
      }
    }),
  );

  for (const { img, url } of targets) {
    const id = stored.get(url);
    if (id) img.setAttribute("src", imageRoute(paperId, id));
    else img.remove();
  }
  return document.body.innerHTML;
}
