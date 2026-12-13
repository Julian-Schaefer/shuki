import { describe, expect, it } from "vitest";
import { extractXPost, isXPostUrl } from "./extract-x-post";

/** Mirrors how x.com embeds the post's GraphQL response in its server-rendered page. */
function page(result: unknown) {
  const payload = JSON.stringify({ data: { tweet_result_by_rest_id: { rest_id: "42", result } } });
  return `<html><head><meta property="og:title" content="Someone on X"></head><body><script>($R=>$R[1]={kind:0,value:${JSON.stringify(payload)}})($R)</script></body></html>`;
}

const author = { core: { name: "Ada Lovelace", screen_name: "ada" } };

describe("extractXPost", () => {
  it("formats long posts with headings, lists, links and mentions", () => {
    const text = [
      "How I'd learn evals & more <fast>.",
      "STAGE 1: DATASETS",
      "- Learn: curation\n- Practice: build one with @bob",
      "Read https://t.co/abc #evals",
    ].join("\n\n");
    const article = extractXPost(
      page({
        __typename: "Tweet",
        rest_id: "42",
        core: { user_results: { result: author } },
        details: { full_text: "truncated", created_at_ms: Date.UTC(2026, 11, 12) },
        note_tweet: {
          note_tweet_results: {
            result: {
              text,
              entity_set: {
                urls: [
                  {
                    url: "https://t.co/abc",
                    expanded_url: "https://example.org/guide",
                    display_url: "example.org/guide",
                  },
                ],
              },
            },
          },
        },
      }),
      "https://x.com/ada/status/42",
    );

    expect(article?.title).toBe("How I'd learn evals & more <fast>.");
    expect(article?.authors).toEqual([{ name: "Ada Lovelace (@ada)" }]);
    expect(article?.year).toBe(2026);
    expect(article?.siteName).toBe("X");
    expect(article?.html).toContain("<p>How I'd learn evals &amp; more &lt;fast&gt;.</p>");
    expect(article?.html).toContain("<h3>STAGE 1: DATASETS</h3>");
    expect(article?.html).toContain(
      '<ul><li>Learn: curation</li><li>Practice: build one with <a href="https://x.com/bob"',
    );
    expect(article?.html).toContain('href="https://example.org/guide"');
    expect(article?.html).toContain(">example.org/guide</a>");
    expect(article?.text).toContain("Read https://example.org/guide #evals");
  });

  it("shows photos instead of their t.co links and includes quoted posts", () => {
    const article = extractXPost(
      page({
        __typename: "Tweet",
        rest_id: "42",
        core: { user_results: { result: author } },
        details: { full_text: "Four more years. http://t.co/pic" },
        media_entities2: [
          {
            type: "photo",
            media_url_https: "https://pbs.twimg.com/media/a.jpg",
            indices: [17, 32],
          },
        ],
        quoted_tweet_results: {
          result: {
            rest_id: "7",
            core: { user_results: { result: { core: { name: "Bob", screen_name: "bob" } } } },
            details: { full_text: "The original" },
          },
        },
      }),
      "https://twitter.com/ada/status/42",
    );

    expect(article?.html).not.toContain("t.co");
    expect(article?.html).toContain('<img src="https://pbs.twimg.com/media/a.jpg"');
    expect(article?.imageUrl).toBe("https://pbs.twimg.com/media/a.jpg");
    expect(article?.html).toContain(
      "<blockquote><p><strong>Bob (@bob)</strong></p><p>The original</p>",
    );
  });

  it("leaves other pages to the generic extractor", () => {
    expect(isXPostUrl("https://x.com/ada/status/42")).toBe(true);
    expect(isXPostUrl("https://x.com/ada")).toBe(false);
    expect(
      extractXPost(
        "<html><body>JavaScript is not available.</body></html>",
        "https://x.com/ada/status/42",
      ),
    ).toBeNull();
  });
});
