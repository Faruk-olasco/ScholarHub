import assert from "node:assert/strict";
import test from "node:test";
import worker from "./watch-feed-worker.js";
import { YOUTUBE_CHANNELS } from "./watch-rss-channels.js";

function makeAtomFeed(source, index) {
  let firstVideoId = "";
  const entries = Array.from({ length: 15 }, (_, entryIndex) => {
    const number = index * 15 + entryIndex;
    const videoId = `v${String(number).padStart(10, "0")}`;
    if (number === 0) firstVideoId = videoId;
    const title = number === 0 ? "Test &amp; Atom title" : `Test upload ${number}`;
    return `<entry><yt:videoId>${videoId}</yt:videoId><id>yt:video:${videoId}</id><title>${title}</title><author><name>${source.name}</name></author><published>2026-11-27T08:00:00+00:00</published></entry>`;
  }).join("");
  return {
    firstVideoId,
    xml: `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">${entries}</feed>`,
  };
}

function makeKv() {
  const values = new Map();
  const writes = [];
  return {
    values,
    writes,
    async get(key, type) {
      const value = values.get(key);
      if (value == null) return null;
      return type === "json" ? JSON.parse(value) : value;
    },
    async put(key, value, options) {
      values.set(key, value);
      writes.push({ key, options });
    },
  };
}

test("approved feeds sync and deduplicate into an RSS-only feed", async () => {
  assert.equal(YOUTUBE_CHANNELS.length, 40);
  assert.equal(new Set(YOUTUBE_CHANNELS.map((source) => source.channelId)).size, 40);
  assert.ok(YOUTUBE_CHANNELS.every((source) => /^UC[A-Za-z0-9_-]{22}$/.test(source.channelId)));

  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const kv = makeKv();
  let fetchCalls = 0;
  globalThis.caches = {};
  globalThis.fetch = async (input) => {
    fetchCalls++;
    const url = new URL(typeof input === "string" ? input : input.url);
    const channelId = url.searchParams.get("channel_id");
    const index = YOUTUBE_CHANNELS.findIndex((source) => source.channelId === channelId);
    assert.notEqual(index, -1, `unexpected channel ID: ${channelId}`);
    const feed = makeAtomFeed(YOUTUBE_CHANNELS[index], index);
    return new Response(feed.xml, { status: 200, headers: { "content-type": "application/atom+xml" } });
  };

  try {
    const env = { WATCH_FEED_KV: kv, WATCH_ADMIN_TOKEN: "test-secret" };
    const origin = "https://scholarhub.smartaiintel.com";
    const denied = await worker.fetch(new Request(`${origin}/api/watch/admin/sync-youtube`, { method: "POST" }), env);
    assert.equal(denied.status, 401);
    assert.equal(fetchCalls, 0);

    const sync = await worker.fetch(new Request(`${origin}/api/watch/admin/sync-youtube`, {
      method: "POST",
      headers: { authorization: "Bearer test-secret" },
    }), env);
    const syncResult = await sync.json();
    assert.equal(sync.status, 200);
    assert.equal(syncResult.channelCount, 40);
    assert.equal(syncResult.successfulSources, 40);
    assert.equal(syncResult.failedSources, 0);
    assert.equal(syncResult.addedCount, 500);
    assert.equal(syncResult.videoCount, 500);
    assert.equal(fetchCalls, 40);

    const feedResponse = await worker.fetch(new Request(`${origin}/api/watch/feed`), env);
    const feed = await feedResponse.json();
    assert.equal(feed.count, 500);
    assert.equal(feed.items.find((item) => item.embedId === "v0000000000").title, "Test & Atom title");
    assert.equal(feed.items[0].provider, "youtube");
    assert.equal(Object.hasOwn(feed.items[0], "platform"), false);
    assert.equal(Object.hasOwn(feed, "sourceCounts"), false);

    await worker.scheduled({ cron: "0 */6 * * *" }, env);
    assert.equal(fetchCalls, 80);
    const afterCron = await worker.fetch(new Request(`${origin}/api/watch/feed`), env);
    const finalFeed = await afterCron.json();
    assert.equal(finalFeed.count, 500);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test("Watch feed API preflight permits the Android Capacitor WebView origin", async () => {
  const origin = "https://scholarhub.smartaiintel.com";
  const response = await worker.fetch(new Request(`${origin}/api/watch/admin/sync-youtube`, {
    method: "OPTIONS",
    headers: {
      origin: "https://localhost",
      "access-control-request-method": "POST",
      "access-control-request-headers": "authorization,content-type",
    },
  }), {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://localhost");
  assert.match(response.headers.get("access-control-allow-methods") || "", /POST/);
  assert.match(response.headers.get("access-control-allow-headers") || "", /Authorization/i);
});

test("Watch API responses include CORS only for the approved webview origins", async () => {
  const origin = "https://scholarhub.smartaiintel.com";
  const allowed = await worker.fetch(new Request(`${origin}/api/watch/admin/sync-youtube`, {
    method: "POST", headers: { origin: "capacitor://localhost" }, body: "{}",
  }), { WATCH_ADMIN_TOKEN: "test-secret" });
  assert.equal(allowed.status, 401);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "capacitor://localhost");
  const denied = await worker.fetch(new Request(`${origin}/api/watch/admin/sync-youtube`, {
    method: "POST", headers: { origin: "https://not-scholarhub.example" }, body: "{}",
  }), { WATCH_ADMIN_TOKEN: "test-secret" });
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
});

