import test from "node:test";
import assert from "node:assert/strict";
import worker from "./share-preview-worker.js";

const SOURCE_IMAGE = "https://source.example.org/galway-main-image.jpg";
const SUPABASE = "https://project.supabase.co";
const VALID_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lYQAAAAASUVORK5CYII=", "base64");

function scholarshipRow() {
  return {
    id: "galway-2027",
    title: "University of Galway PhD Scholarships 2027",
    summary: "Funded doctoral studies in Ireland.",
    source: "Global South Opportunities",
    deadline: "2027-01-08",
    countries: "Ireland",
    regions: "Europe",
    levels: "phd",
    fields: "Research",
    funding: "fully funded",
    tier: "",
    image: SOURCE_IMAGE,
    logo: "https://source.example.org/logo.png",
    org: "University of Galway",
    url: "https://source.example.org/scholarship",
  };
}

async function withMockFetch(storageResponseForRequest, run) {
  const originalFetch = globalThis.fetch;
  const rangeRequests = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/scholarships") {
      return Response.json([scholarshipRow()], { status: 200 });
    }
    if (url.pathname.includes("/storage/v1/object/public/cards/")) {
      const range = init.headers && init.headers.Range;
      rangeRequests.push({ url: url.toString(), range });
      return storageResponseForRequest(range);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  try { return await run(rangeRequests); }
  finally { globalThis.fetch = originalFetch; }
}

function rangeResponse(png, range) {
  if (!range) return new Response(png, { status: 200, headers: { "content-type": "image/png", "content-length": String(png.length) } });
  const body = range === "bytes=0-32" ? png.subarray(0, 33) : png.subarray(png.length - 12);
  const start = range === "bytes=0-32" ? 0 : png.length - 12;
  const end = start + body.length - 1;
  return new Response(body, {
    status: 206,
    headers: {
      "content-type": "image/png",
      "content-length": String(body.length),
      "content-range": `bytes ${start}-${end}/${png.length}`,
    },
  });
}

async function shareResponse({ version = "", userAgent = "WhatsApp/2.24.10.75 A" } = {}) {
  const query = version ? `?v=${encodeURIComponent(version)}` : "";
  const request = new Request(`https://scholarhub.smartaiintel.com/share/s/galway-2027${query}`, {
    headers: { "user-agent": userAgent },
  });
  return worker.fetch(request, { SUPABASE_URL: SUPABASE, SUPABASE_ANON_KEY: "test-anon-key" });
}

test("uses a valid app-generated PNG as the social preview image", async () => {
  await withMockFetch((range) => rangeResponse(VALID_PNG, range), async (rangeRequests) => {
    const response = await shareResponse();
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /property="og:image" content="https:\/\/scholarhub\.smartaiintel\.com\/share\/image\/card\/scholarship\/galway-2027"/);
    assert.match(html, /property="og:image:type" content="image\/png"/);
    assert.match(html, /property="og:image:width" content="1080"/);
    assert.match(html, /property="og:image:height" content="1080"/);
    assert.match(html, /University of Galway PhD Scholarships 2027/);
    assert.match(html, /property="og:description"/);
    assert.match(html, /https:\/\/scholarhub\.smartaiintel\.com\/\?s=galway-2027/);
    assert.deepEqual(rangeRequests.map((x) => x.range), ["bytes=0-32", "bytes=-12"]);
  });
});

test("propagates the share version to the generated OG image URL and Storage validation reads", async () => {
  await withMockFetch((range) => rangeResponse(VALID_PNG, range), async (rangeRequests) => {
    const response = await shareResponse({ version: "1796457153" });
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /property="og:image" content="https:\/\/scholarhub\.smartaiintel\.com\/share\/image\/card\/scholarship\/galway-2027\?v=1796457153"/);
    assert.match(html, /property="og:url" content="https:\/\/scholarhub\.smartaiintel\.com\/share\/s\/galway-2027\?v=1796457153"/);
    assert.ok(rangeRequests.every((request) => new URL(request.url).searchParams.get("v") === "1796457153"));
  });
});

test("proxies a valid card from the ScholarHub origin with public cache headers", async () => {
  await withMockFetch((range) => rangeResponse(VALID_PNG, range), async (rangeRequests) => {
    const request = new Request("https://scholarhub.smartaiintel.com/share/image/card/scholarship/galway-2027?v=1796457153");
    const response = await worker.fetch(request, { SUPABASE_URL: SUPABASE, SUPABASE_ANON_KEY: "test-anon-key" });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.match(response.headers.get("cache-control"), /public/);
    assert.equal(Buffer.from(await response.arrayBuffer()).compare(VALID_PNG), 0);
    assert.equal(new URL(rangeRequests.at(-1).url).searchParams.get("v"), "1796457153");
    assert.equal(rangeRequests.at(-1).range, undefined);
  });
});

test("regular visitors follow the preview link through to its matching ScholarHub item", async () => {
  await withMockFetch((range) => rangeResponse(VALID_PNG, range), async () => {
    const response = await shareResponse({ version: "1796457153", userAgent: "Mozilla/5.0" });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "https://scholarhub.smartaiintel.com/?s=galway-2027");
  });
});

test("rejects a two-byte JSON object disguised as PNG and never falls back to the source image", async () => {
  const invalid = Buffer.from("{}");
  await withMockFetch((range) => {
    const body = invalid.subarray(0, 2);
    return new Response(body, {
      status: 206,
      headers: { "content-type": "image/png", "content-length": "2", "content-range": "bytes 0-1/2" },
    });
  }, async (rangeRequests) => {
    const response = await shareResponse();
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.doesNotMatch(html, /property="og:image"/);
    assert.doesNotMatch(html, /twitter:image/);
    assert.match(html, /name="twitter:card" content="summary"/);
    assert.doesNotMatch(html, /source\.example\.org/);
    assert.deepEqual(rangeRequests.map((x) => x.range), ["bytes=0-32"]);
  });
});

test("rejects a bad PNG header even when the object claims to be long enough", async () => {
  const invalid = Buffer.alloc(68, 1);
  await withMockFetch((range) => rangeResponse(invalid, range), async (rangeRequests) => {
    const html = await (await shareResponse()).text();
    assert.doesNotMatch(html, /property="og:image"/);
    assert.doesNotMatch(html, /source\.example\.org/);
    assert.deepEqual(rangeRequests.map((x) => x.range), ["bytes=0-32"]);
  });
});

test("rejects a missing PNG IEND footer", async () => {
  const truncated = Buffer.concat([VALID_PNG.subarray(0, VALID_PNG.length - 12), Buffer.alloc(12, 0)]);
  await withMockFetch((range) => rangeResponse(truncated, range), async (rangeRequests) => {
    const html = await (await shareResponse()).text();
    assert.doesNotMatch(html, /property="og:image"/);
    assert.deepEqual(rangeRequests.map((x) => x.range), ["bytes=0-32", "bytes=-12"]);
  });
});
