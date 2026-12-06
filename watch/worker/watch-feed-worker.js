import { YOUTUBE_CHANNELS } from "./watch-rss-channels.js";

const FEED_PATH = "/api/watch/feed";
const RSS_SYNC_PATH = "/api/watch/admin/sync-youtube";
const RSS_ARCHIVE_KEY = "watch:youtube-rss:v1";
const FEED_EDGE_CACHE_SECONDS = 60;
const MAX_RSS_CLIPS = 500;
const MAX_RSS_BYTES = 300 * 1024;
const RSS_FETCH_BATCH_SIZE = 5;
const RSS_FETCH_TIMEOUT_MS = 12000;
const PUBLIC_ORIGIN = "https://scholarhub.smartaiintel.com";
// Narrow CORS allowlist for the public web app and Capacitor WebViews. This is Watch API-only.
const WATCH_CORS_ORIGINS = new Set([PUBLIC_ORIGIN, "https://localhost", "capacitor://localhost", "http://localhost"]);

function watchCorsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  if (!WATCH_CORS_ORIGINS.has(origin)) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function addWatchCors(request, response) {
  const cors = watchCorsHeaders(request);
  if (!cors) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(cors)) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function watchPreflight(request) {
  const headers = watchCorsHeaders(request);
  if (!headers) return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  return new Response(null, { status: 204, headers });
}
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CATEGORY_IDS = new Set(["ai", "gadgets", "science", "mix"]);

function jsonResponse(payload, status, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      ...headers,
    },
  });
}

function cleanText(value, maxLength) {
  let text = String(value == null ? "" : value)
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, Math.max(1, maxLength - 1));
  return (cut.replace(/\s+\S*$/, "") || cut).trimEnd() + "…";
}

function youtubeIdFromUrl(url, host) {
  let id = "";
  if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] || "";
  else if (["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"].includes(host)) {
    id = url.searchParams.get("v") || "";
    if (!id) {
      const parts = url.pathname.split("/").filter(Boolean);
      const marker = parts.findIndex((part) => ["shorts", "embed", "live", "v"].includes(part.toLowerCase()));
      if (marker >= 0) id = parts[marker + 1] || "";
    }
  }
  return YOUTUBE_ID_RE.test(id) ? id : "";
}

function normalizeClip(input) {
  if (!input || typeof input !== "object") return null;
  const rawUrl = String(input.url || input.link || "").trim();
  if (!rawUrl || rawUrl.length > 2048) return null;
  let parsed;
  try { parsed = new URL(rawUrl); }
  catch (error) { return null; }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const videoId = youtubeIdFromUrl(parsed, host);
  if (!videoId) return null;
  const category = CATEGORY_IDS.has(String(input.category || "").toLowerCase()) ? String(input.category).toLowerCase() : "mix";
  return {
    id: `youtube-${videoId}`,
    provider: "youtube",
    embedId: videoId,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
    title: cleanText(input.title, 180),
    creator: cleanText(input.creator || input.channel, 120),
    category,
    summary: cleanText(input.summary, 300) || "Open the original video for its full title and details.",
  };
}

function lagosDate() {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
  } catch (error) {
    return new Date().toISOString().slice(0, 10);
  }
}

function bearerToken(request) {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

function tokenMatches(supplied, expected) {
  if (!supplied || !expected || supplied.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  return mismatch === 0;
}

async function readManifest(env, key) {
  if (!env.WATCH_FEED_KV) throw new Error("feed_storage_unconfigured");
  const manifest = await env.WATCH_FEED_KV.get(key, "json");
  if (!manifest || !Array.isArray(manifest.items)) return null;
  return manifest;
}

function normalizeArchivedRssItem(raw) {
  const clip = normalizeClip(raw);
  if (!clip || clip.provider !== "youtube") return null;
  const publishedTime = Date.parse(String(raw.publishedAt || ""));
  return {
    ...clip,
    publishedAt: Number.isFinite(publishedTime) ? new Date(publishedTime).toISOString() : "",
  };
}

function latestIsoDate(values) {
  const valid = values
    .map((value) => String(value || ""))
    .filter((value) => Number.isFinite(Date.parse(value)));
  if (!valid.length) return "";
  return valid.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

async function buildFeedPayload(env) {
  const rss = await readManifest(env, RSS_ARCHIVE_KEY);
  const items = [];
  const seen = new Set();
  for (const raw of (rss && Array.isArray(rss.items)) ? rss.items : []) {
    const clip = normalizeArchivedRssItem(raw);
    if (!clip || seen.has(clip.id)) continue;
    seen.add(clip.id);
    items.push(clip);
    if (items.length >= MAX_RSS_CLIPS) break;
  }

  const rssLastSyncAt = String((rss && rss.lastSyncAt) || "");
  const rssLastSuccessAt = String((rss && rss.lastSuccessfulSyncAt) || "");
  return {
    items,
    count: items.length,
    day: lagosDate(),
    updatedAt: latestIsoDate([rssLastSuccessAt, rssLastSyncAt]),
    lastRssSyncAt: rssLastSyncAt,
    lastRssSuccessfulSyncAt: rssLastSuccessAt,
    lastRssAddedCount: Number((rss && rss.addedCount) || 0),
    rssChannels: {
      configured: YOUTUBE_CHANNELS.length,
      succeeded: Number((rss && rss.successfulSources) || 0),
      failed: Number((rss && rss.failedSources) || 0),
    },
  };
}

function feedCacheKey(origin) {
  return new Request(new URL(FEED_PATH, origin).toString(), { method: "GET" });
}

function cachedFeedResponse(payload) {
  return jsonResponse(payload, 200, {
    "Cache-Control": `public, max-age=0, s-maxage=${FEED_EDGE_CACHE_SECONDS}, stale-while-revalidate=${FEED_EDGE_CACHE_SECONDS}`,
  });
}

async function warmFeedCache(env, origin) {
  const cache = typeof caches !== "undefined" && caches.default ? caches.default : null;
  if (!cache) return;
  try {
    const payload = await buildFeedPayload(env);
    await cache.put(feedCacheKey(origin || PUBLIC_ORIGIN), cachedFeedResponse(payload));
  } catch (error) {
    // KV remains authoritative. Cache warming is best effort.
  }
}

async function serveFeed(request, env) {
  const cache = typeof caches !== "undefined" && caches.default ? caches.default : null;
  const key = feedCacheKey(new URL(request.url).origin);
  if (cache) {
    try {
      const cached = await cache.match(key);
      if (cached) return cached;
    } catch (error) {}
  }

  try {
    return cachedFeedResponse(await buildFeedPayload(env));
  } catch (error) {
    return jsonResponse({ error: "feed_storage_unavailable" }, 503);
  }
}

function decodeXmlText(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (match, hex) => {
      const code = parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&#(\d+);/g, (match, number) => {
      const code = Number(number);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function xmlElementText(xml, tagName) {
  const match = String(xml || "").match(new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}\\s*>`, "i"));
  return match ? cleanText(decodeXmlText(match[1]), 2000) : "";
}

function videoIdFromEntry(entry) {
  const tagged = xmlElementText(entry, "yt:videoId");
  if (YOUTUBE_ID_RE.test(tagged)) return tagged;
  const atomId = xmlElementText(entry, "id");
  const idMatch = atomId.match(/(?:^|:)yt:video:([A-Za-z0-9_-]{11})$/);
  if (idMatch) return idMatch[1];
  const link = String(entry || "").match(/<link\b[^>]*\bhref=["']https?:\/\/[^"']*?[?&]v=([A-Za-z0-9_-]{11})[^"']*["'][^>]*>/i);
  return link ? link[1] : "";
}

function parseYoutubeAtom(xml, source) {
  const text = String(xml || "");
  if (!/<feed\b/i.test(text)) throw new Error("invalid_atom_feed");
  const entries = text.match(/<entry\b[^>]*>[\s\S]*?<\/entry>/gi) || [];
  const items = [];
  for (const entry of entries) {
    const videoId = videoIdFromEntry(entry);
    if (!YOUTUBE_ID_RE.test(videoId)) continue;
    const authorBlock = (entry.match(/<author\b[^>]*>([\s\S]*?)<\/author>/i) || [])[1] || "";
    const title = xmlElementText(entry, "title");
    const creator = xmlElementText(authorBlock, "name") || source.name;
    const publishedRaw = xmlElementText(entry, "published") || xmlElementText(entry, "updated");
    const publishedTime = Date.parse(publishedRaw);
    const description = xmlElementText(entry, "media:description") || xmlElementText(entry, "description");
    items.push({
      id: `youtube-${videoId}`,
      provider: "youtube",
      embedId: videoId,
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
      title: cleanText(title, 180),
      creator: cleanText(creator, 120),
      category: CATEGORY_IDS.has(source.category) ? source.category : "mix",
      summary: cleanText(description, 300),
      publishedAt: Number.isFinite(publishedTime) ? new Date(publishedTime).toISOString() : "",
    });
  }
  return items;
}

async function fetchYoutubeChannel(source) {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(source.channelId)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RSS_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        Accept: "application/atom+xml, application/xml;q=0.9, */*;q=0.8",
        "Cache-Control": "no-cache",
        "User-Agent": "ScholarHub-Watch-RSS/1.0",
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`http_${response.status}`);
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > MAX_RSS_BYTES) throw new Error("feed_too_large");
    const xml = await response.text();
    if (new TextEncoder().encode(xml).byteLength > MAX_RSS_BYTES) throw new Error("feed_too_large");
    return { ok: true, items: parseYoutubeAtom(xml, source) };
  } catch (error) {
    return { ok: false, items: [], error: String(error && error.message ? error.message : "rss_fetch_failed") };
  } finally {
    clearTimeout(timeout);
  }
}

function publishedMillis(item) {
  const value = Date.parse(String(item && item.publishedAt || ""));
  return Number.isFinite(value) ? value : 0;
}

async function syncYoutubeFeeds(env, origin) {
  if (!env.WATCH_FEED_KV) throw new Error("feed_storage_unconfigured");
  const previous = await readManifest(env, RSS_ARCHIVE_KEY);
  const oldItems = [];
  const previousIds = new Set();
  for (const raw of (previous && Array.isArray(previous.items)) ? previous.items : []) {
    const item = normalizeArchivedRssItem(raw);
    if (!item || previousIds.has(item.id)) continue;
    previousIds.add(item.id);
    oldItems.push(item);
  }

  const collected = [];
  let successfulSources = 0;
  let failedSources = 0;
  for (let offset = 0; offset < YOUTUBE_CHANNELS.length; offset += RSS_FETCH_BATCH_SIZE) {
    const batch = YOUTUBE_CHANNELS.slice(offset, offset + RSS_FETCH_BATCH_SIZE);
    const results = await Promise.all(batch.map(fetchYoutubeChannel));
    for (const result of results) {
      if (!result.ok) {
        failedSources++;
        continue;
      }
      successfulSources++;
      collected.push(...result.items);
    }
  }

  const byId = new Map();
  for (const raw of [...collected, ...oldItems]) {
    const item = normalizeArchivedRssItem(raw);
    if (!item || byId.has(item.id)) continue;
    byId.set(item.id, item);
  }
  const items = Array.from(byId.values())
    .sort((a, b) => publishedMillis(b) - publishedMillis(a))
    .slice(0, MAX_RSS_CLIPS);
  const addedCount = items.reduce((count, item) => count + (!previousIds.has(item.id) ? 1 : 0), 0);
  const now = new Date().toISOString();
  const archive = {
    version: 1,
    lastSyncAt: now,
    lastSuccessfulSyncAt: successfulSources > 0 ? now : String((previous && previous.lastSuccessfulSyncAt) || ""),
    successfulSources,
    failedSources,
    addedCount,
    count: items.length,
    items,
  };
  await env.WATCH_FEED_KV.put(RSS_ARCHIVE_KEY, JSON.stringify(archive));
  await warmFeedCache(env, origin || PUBLIC_ORIGIN);

  return {
    ok: true,
    channelCount: YOUTUBE_CHANNELS.length,
    successfulSources,
    failedSources,
    addedCount,
    videoCount: items.length,
    lastSyncAt: archive.lastSyncAt,
    lastSuccessfulSyncAt: archive.lastSuccessfulSyncAt,
  };
}

async function adminYoutubeSync(request, env) {
  const expected = String(env.WATCH_ADMIN_TOKEN || "");
  if (!tokenMatches(bearerToken(request), expected)) return jsonResponse({ error: "unauthorized" }, 401);
  if (!env.WATCH_FEED_KV) return jsonResponse({ error: "feed_storage_unconfigured" }, 503);
  try {
    const result = await syncYoutubeFeeds(env, new URL(request.url).origin);
    const payload = await buildFeedPayload(env);
    return jsonResponse({ ...result, count: payload.count, videoCount: payload.count }, 200);
  } catch (error) {
    const status = String(error && error.message || "") === "feed_storage_unconfigured" ? 503 : 502;
    return jsonResponse({ error: "youtube_rss_sync_failed" }, status);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return watchPreflight(request);
    let response;
    if (url.pathname === FEED_PATH) {
      if (request.method !== "GET") response = new Response("Method not allowed", { status: 405, headers: { Allow: "GET, OPTIONS" } });
      else response = await serveFeed(request, env || {});
    } else if (url.pathname === RSS_SYNC_PATH) {
      if (request.method !== "POST") response = new Response("Method not allowed", { status: 405, headers: { Allow: "POST, OPTIONS" } });
      else response = await adminYoutubeSync(request, env || {});
    } else response = jsonResponse({ error: "not_found" }, 404);
    return addWatchCors(request, response);
  },

  async scheduled(controller, env) {
    try {
      const result = await syncYoutubeFeeds(env || {}, PUBLIC_ORIGIN);
      console.log(JSON.stringify({
        event: "watch_youtube_rss_sync",
        cron: String(controller && controller.cron || ""),
        succeeded: result.successfulSources,
        failed: result.failedSources,
        added: result.addedCount,
        pool: result.videoCount,
      }));
    } catch (error) {
      console.error(JSON.stringify({ event: "watch_youtube_rss_sync_error", error: String(error && error.message || "rss_sync_failed") }));
    }
  },
};
