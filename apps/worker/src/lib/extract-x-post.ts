import { type ExtractedArticle, sanitize } from "./extract-article";

const X_POST_URL = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/i;

type UrlEntity = { url?: string; expanded_url?: string; display_url?: string };
type MediaEntity = UrlEntity & {
  type?: string;
  media_url_https?: string;
  ext_alt_text?: string;
  indices?: [number, number];
};
type User = {
  core?: { name?: string; screen_name?: string };
  legacy?: { name?: string; screen_name?: string; profile_image_url_https?: string };
  avatar?: { image_url?: string };
};
type Tweet = {
  __typename?: string;
  tweet?: Tweet;
  rest_id?: string;
  core?: { user_results?: { result?: User } };
  details?: { full_text?: string; created_at_ms?: number };
  legacy?: {
    full_text?: string;
    created_at?: string;
    entities?: { urls?: UrlEntity[]; media?: MediaEntity[] };
    extended_entities?: { media?: MediaEntity[] };
  };
  note_tweet?: {
    note_tweet_results?: { result?: { text?: string; entity_set?: { urls?: UrlEntity[] } } };
  };
  url_entities?: UrlEntity[];
  media_entities2?: MediaEntity[];
  quoted_tweet_results?: { result?: Tweet };
  quoted_status_result?: { result?: Tweet };
};

type Post = {
  text: string;
  author: { name: string; handle: string; avatar: string | null };
  createdAt: Date | null;
  urls: UrlEntity[];
  media: MediaEntity[];
  /** t.co links that only point at the attached media. */
  mediaLinks: Set<string>;
  quoted: Post | null;
  url: string;
};

export const isXPostUrl = (url: string) => X_POST_URL.test(url);

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const decodeEntities = (value: string) =>
  value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** X server-renders the post's GraphQL response as a JS string literal inside a script. */
function findTweetResult(html: string, id: string): Tweet | null {
  const marker = 'value:"{\\"data\\":{\\"tweet_result_by_rest_id\\"';
  for (let start = html.indexOf(marker); start !== -1; start = html.indexOf(marker, start + 1)) {
    const open = start + "value:".length;
    let end = open + 1;
    for (let escaped = false; end < html.length; end++) {
      const char = html[end];
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') break;
    }
    try {
      const json = JSON.parse(JSON.parse(html.slice(open, end + 1)) as string) as {
        data?: { tweet_result_by_rest_id?: { result?: Tweet } };
      };
      let result = json.data?.tweet_result_by_rest_id?.result;
      if (result?.__typename === "TweetWithVisibilityResults") result = result.tweet;
      if (result && (!result.rest_id || result.rest_id === id)) return result;
    } catch {
      // Not the payload we're after; keep looking.
    }
  }
  return null;
}

function toPost(tweet: Tweet, depth = 0): Post | null {
  const note = tweet.note_tweet?.note_tweet_results?.result;
  const text = note?.text ?? tweet.details?.full_text ?? tweet.legacy?.full_text;
  if (!text) return null;
  const user = tweet.core?.user_results?.result;
  const name = user?.core?.name ?? user?.legacy?.name ?? "";
  const handle = user?.core?.screen_name ?? user?.legacy?.screen_name ?? "";
  const avatar = user?.avatar?.image_url ?? user?.legacy?.profile_image_url_https ?? null;
  const createdAt = tweet.details?.created_at_ms
    ? new Date(tweet.details.created_at_ms)
    : tweet.legacy?.created_at
      ? new Date(tweet.legacy.created_at)
      : null;
  const quoted = tweet.quoted_tweet_results?.result ?? tweet.quoted_status_result?.result;
  const media =
    tweet.media_entities2 ??
    tweet.legacy?.extended_entities?.media ??
    tweet.legacy?.entities?.media ??
    [];
  // Indices count code points, not UTF-16 units.
  const codePoints = Array.from(text);
  const mediaLinks = new Set(
    media.flatMap((item) => [
      item.url ?? "",
      item.indices ? codePoints.slice(...item.indices).join("") : "",
    ]),
  );
  mediaLinks.delete("");
  return {
    text: decodeEntities(text),
    author: {
      name: name || handle,
      handle,
      avatar: avatar?.replace("_normal.", "_400x400.") ?? null,
    },
    createdAt: createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt : null,
    urls: [
      ...(note?.entity_set?.urls ?? []),
      ...(tweet.url_entities ?? tweet.legacy?.entities?.urls ?? []),
    ],
    media,
    mediaLinks,
    quoted: quoted && depth === 0 ? toPost(quoted, 1) : null,
    url: `https://x.com/${handle || "i"}/status/${tweet.rest_id ?? ""}`,
  };
}

function link(href: string, label: string) {
  return `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

/** Turns t.co links back into their targets and links mentions and hashtags. */
function inlineHtml(text: string, post: Post): string {
  return text
    .split(/(https?:\/\/\S+|(?<![\w@])@\w{1,15}|(?<![\w#])#\w+)/)
    .map((part, index) => {
      if (index % 2 === 0) return escapeHtml(part);
      if (part.startsWith("@")) return link(`https://x.com/${part.slice(1)}`, part);
      if (part.startsWith("#")) return link(`https://x.com/hashtag/${part.slice(1)}`, part);
      if (post.mediaLinks.has(part)) return "";
      const entity = post.urls.find((url) => url.url === part);
      const href = entity?.expanded_url ?? part;
      return link(href, entity?.display_url ?? href.replace(/^https?:\/\/(www\.)?/, ""));
    })
    .join("")
    .trim();
}

const LIST_ITEM = /^\s*(?:[-•*–]|(\d+)[.)])\s+/;
const isHeading = (line: string) =>
  line.length <= 100 && /\p{Lu}.*\p{Lu}/u.test(line) && !/\p{Ll}/u.test(line);

/** Posts are plain text, so paragraphs, lists and all-caps headings are read from the layout. */
function bodyHtml(post: Post): { html: string; text: string } {
  const blocks = post.text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const html: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const tag = list.ordered ? "ol" : "ul";
    html.push(`<${tag}>${list.items.map((item) => `<li>${item}</li>`).join("")}</${tag}>`);
    list = null;
  };

  for (const block of blocks) {
    const lines = block.split("\n").map((line) => line.trim());
    if (lines.every((line) => LIST_ITEM.test(line))) {
      const ordered = lines.every((line) => line.match(LIST_ITEM)?.[1]);
      if (list?.ordered !== Boolean(ordered)) flush();
      list ??= { ordered: Boolean(ordered), items: [] };
      for (const line of lines) list.items.push(inlineHtml(line.replace(LIST_ITEM, ""), post));
      continue;
    }
    flush();
    if (lines.length === 1 && isHeading(block)) html.push(`<h3>${inlineHtml(block, post)}</h3>`);
    else html.push(`<p>${lines.map((line) => inlineHtml(line, post)).join("<br>")}</p>`);
  }
  flush();

  for (const media of post.media) {
    if (!media.media_url_https) continue;
    const caption =
      media.type === "photo"
        ? ""
        : `<figcaption>${link(post.url, "Watch the video on X")}</figcaption>`;
    html.push(
      `<figure><img src="${escapeHtml(media.media_url_https)}" alt="${escapeHtml(media.ext_alt_text ?? "")}">${caption}</figure>`,
    );
  }

  const text = blocks
    .join("\n\n")
    .replace(
      /https?:\/\/t\.co\/\w+/g,
      (short) => post.urls.find((url) => url.url === short)?.expanded_url ?? "",
    )
    .trim();
  return { html: html.join("\n"), text };
}

const byline = (post: Post) =>
  post.author.handle ? `${post.author.name} (@${post.author.handle})` : post.author.name;

function titleOf(post: Post): string {
  const firstLine =
    post.text
      .replace(/https?:\/\/\S+/g, "")
      .trim()
      .split("\n")[0]
      ?.trim() ?? "";
  if (!firstLine) return `Post by ${byline(post)}`;
  if (firstLine.length <= 120) return firstLine;
  return `${firstLine.slice(0, 120).replace(/\s+\S*$/, "")}…`;
}

export function extractXPost(html: string, url: string): ExtractedArticle | null {
  const id = url.match(X_POST_URL)?.[1];
  const tweet = id ? findTweetResult(html, id) : null;
  const post = tweet ? toPost(tweet) : null;
  if (!post) return null;

  const body = bodyHtml(post);
  let content = body.html;
  let text = body.text;
  if (post.quoted) {
    const quoted = bodyHtml(post.quoted);
    content += `\n<blockquote><p><strong>${escapeHtml(byline(post.quoted))}</strong></p>${quoted.html}<p>${link(post.quoted.url, "View quoted post")}</p></blockquote>`;
    text += `\n\n${byline(post.quoted)}:\n${quoted.text}`;
  }
  const photo = post.media.find((media) => media.media_url_https)?.media_url_https;

  return {
    title: titleOf(post),
    description: text.replace(/\s+/g, " ").trim().slice(0, 500) || null,
    siteName: "X",
    imageUrl: photo ?? post.author.avatar,
    authors: post.author.name ? [{ name: byline(post) }] : [],
    doi: null,
    year: post.createdAt?.getUTCFullYear() ?? null,
    html: sanitize(content),
    text,
  };
}
