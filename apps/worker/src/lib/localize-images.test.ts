import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkerContext } from "../context";
import { imageId, localizeImages } from "./localize-images";

const png = new Uint8Array([137, 80, 78, 71]);

function context() {
  const put = vi.fn(async () => {});
  const ctx = {
    env: { CLIPPER_ALLOW_PRIVATE_NETWORKS: true },
    storage: { put },
  } as unknown as WorkerContext;
  return { ctx, put };
}

const run = (ctx: WorkerContext, html: string) =>
  localizeImages(ctx, { userId: "user-1", paperId: "paper-1", html });

afterEach(() => vi.restoreAllMocks());

describe("localizeImages", () => {
  it("stores remote images and points the html at the server", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(png, { headers: { "content-type": "image/png" } }),
    );
    const { ctx, put } = context();

    const html = await run(ctx, '<p>Hi</p><img src="https://cdn.example/a.png" alt="A">');

    const id = imageId("https://cdn.example/a.png");
    expect(html).toContain(`src="/api/papers/paper-1/images/${id}"`);
    expect(html).not.toContain("cdn.example");
    expect(put).toHaveBeenCalledWith(
      expect.objectContaining({
        key: `users/user-1/papers/paper-1/images/${id}`,
        contentType: "image/png",
      }),
    );
  });

  it("fetches an image used twice only once", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        async () => new Response(png, { headers: { "content-type": "image/png" } }),
      );
    const { ctx } = context();

    await run(ctx, '<img src="https://cdn.example/a.png"><img src="https://cdn.example/a.png">');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("removes images that cannot be stored instead of keeping a remote link", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("", { status: 404 }));
    const { ctx } = context();

    const html = await run(ctx, '<p>Text</p><img src="https://cdn.example/gone.png">');

    expect(html).toContain("Text");
    expect(html).not.toContain("<img");
  });

  it("uses srcset when there is no src and drops picture sources", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(png, { headers: { "content-type": "image/png" } }),
    );
    const { ctx } = context();

    const html = await run(
      ctx,
      '<picture><source srcset="https://cdn.example/x.webp"><img srcset="https://cdn.example/s.png 1x, https://cdn.example/l.png 2x"></picture>',
    );

    expect(html).not.toContain("<source");
    expect(html).not.toContain("srcset");
    expect(html).toContain(imageId("https://cdn.example/l.png"));
  });

  it("keeps data URIs and drops other schemes", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { ctx } = context();

    const html = await run(
      ctx,
      '<img src="data:image/gif;base64,R0lGOD"><img src="file:///etc/passwd">',
    );

    expect(html).toContain("data:image/gif;base64,R0lGOD");
    expect(html).not.toContain("file:");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("leaves html without images untouched", async () => {
    const { ctx } = context();
    const html = "<p>No pictures</p>";
    expect(await run(ctx, html)).toBe(html);
  });
});
