const SITE_ORIGIN = "https://scholarhub.smartaiintel.com";
const DEFAULT_IMAGE = `${SITE_ORIGIN}/og-card.jpg`;
const SOCIAL_CRAWLER_RE = /facebookexternalhit|facebookcatalog|facebot|twitterbot|x(?:-twitter)?bot|linkedinbot|whatsapp|telegrambot|discordbot|slackbot|skypeuripreview|pinterest|redditbot|embedly|vkshare|kakaotalk|applebot|line\//i;

const BOARD_LABELS = {
  scholarships: "Scholarships",
  exams: "JAMB / WAEC / Post-UTME",
  campus: "Campus Gist",
  jobs_tech: "Jobs / NYSC / Tech",
  lifestyle: "Lifestyle & Wellness",
  sports: "Sports",
  general: "General Lounge",
};

const EXAM_LABELS = {
  JAMB: "JAMB UTME",
  WAEC: "WAEC SSCE",
  NECO: "NECO SSCE",
  POST_UTME: "Post-UTME",
  UNIV: "University CBT",
  SCHOOL: "School CBT",
};

function cleanText(value, limit = 500) {
  const text = String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, Math.max(0, limit - 1));
  const word = cut.replace(/\s+\S*$/, "");
  return (word || cut).trimEnd() + "…";
}

function html(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function validId(value) {
  return /^[A-Za-z0-9_-]{1,80}$/.test(String(value || ""));
}

function supabaseBase(env) {
  return String(env.SUPABASE_URL || "").replace(/\/+$/, "");
}

function supabaseHeaders(env) {
  const key = String(env.SUPABASE_ANON_KEY || "");
  return { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/json" };
}

async function selectOne(env, table, id, columns, extra = {}) {
  const base = supabaseBase(env);
  const key = String(env.SUPABASE_ANON_KEY || "");
  if (!base || !key) throw new Error("Share preview is not configured.");
  const url = new URL(`${base}/rest/v1/${table}`);
  url.searchParams.set("select", columns);
  url.searchParams.set("id", `eq.${id}`);
  url.searchParams.set("limit", "1");
  for (const [name, value] of Object.entries(extra)) url.searchParams.set(name, value);
  const response = await fetch(url.toString(), { headers: supabaseHeaders(env) });
  if (!response.ok) {
    const error = new Error(`Supabase request failed for ${table}.`);
    error.status = response.status;
    throw error;
  }
  const rows = await response.json();
  return Array.isArray(rows) ? rows[0] || null : null;
}

function fmtDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-NG", {
      timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric",
    }).format(date);
  } catch (e) { return date.toISOString().slice(0, 10); }
}

function fmtDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  try {
    const day = new Intl.DateTimeFormat("en-NG", {
      timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", year: "numeric",
    }).format(date);
    const time = new Intl.DateTimeFormat("en-NG", {
      timeZone: "Africa/Lagos", hour: "numeric", minute: "2-digit",
    }).format(date);
    return `${day} · ${time} WAT`;
  } catch (e) { return date.toISOString(); }
}

function listText(value) {
  if (Array.isArray(value)) return value.map((x) => cleanText(x, 80)).filter(Boolean).join(", ");
  return cleanText(value, 160);
}

function publicImage(value) {
  const raw = cleanText(value, 1500);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    if (/\.svg(?:$|\?)/i.test(url.pathname + url.search)) return "";
    return url.href;
  } catch (e) { return ""; }
}

function cardStoragePath(type, id) {
  if (type === "scholarship") return `s/${encodeURIComponent(id)}.png`;
  if (type === "jobs" || type === "school_news" || type === "tech_news") return `${type}/${encodeURIComponent(id)}.png`;
  if (type === "cbt") return `cbt/${encodeURIComponent(id)}.png`;
  return "";
}

async function publicCardUrl(env, type, id) {
  const path = cardStoragePath(type, id);
  const base = supabaseBase(env);
  if (!path || !base) return "";
  const url = `${base}/storage/v1/object/public/cards/${path}`;
  try {
    const response = await fetch(url, { method: "HEAD" });
    if (response.ok && /^image\//i.test(response.headers.get("content-type") || "image/png")) return url;
  } catch (e) {}
  return "";
}

function titleDescription(title, details, fallback) {
  const safeTitle = cleanText(title, 160) || fallback;
  const description = cleanText(details, 260) || "Explore this update on the ScholarHub website.";
  return { title: `${safeTitle} | ScholarHub`, description };
}

async function loadForumTopic(env, id) {
  try {
    return await selectOne(env, "forum_topics", id,
      "id,board,title,body,author_name,replies_count,media_id,created_at", { hidden: "eq.false" });
  } catch (error) {
    // The website stays shareable before the optional forum-media SQL has been installed.
    if (error.status === 400 || error.status === 404) {
      return await selectOne(env, "forum_topics", id,
        "id,board,title,body,author_name,replies_count,created_at", { hidden: "eq.false" });
    }
    throw error;
  }
}

async function getShareMetadata(env, kind, table, id, shareUrl) {
  if (kind === "s") {
    const row = await selectOne(env, "scholarships", id,
      "id,title,summary,source,published,deadline,countries,regions,levels,fields,funding,tier,image,logo,org,url");
    if (!row) return null;
    const facts = [cleanText(row.org || row.source, 100), listText(row.funding), listText(row.regions || row.countries)];
    if (row.deadline) facts.push(`Deadline ${fmtDate(row.deadline)}`);
    if (row.summary) facts.push(cleanText(row.summary, 190));
    const meta = titleDescription(row.title, facts.filter(Boolean).join(" · "), "Scholarship opportunity");
    const card = await publicCardUrl(env, "scholarship", id);
    return {
      ...meta,
      image: card || publicImage(row.image) || publicImage(row.logo) || DEFAULT_IMAGE,
      imageAlt: cleanText(row.title, 160),
      target: `${SITE_ORIGIN}/?s=${encodeURIComponent(id)}`,
      url: shareUrl,
      kind: "Scholarship",
    };
  }

  if (kind === "n") {
    const allowed = new Set(["jobs", "school_news", "tech_news"]);
    if (!allowed.has(table)) return null;
    const columns = table === "jobs"
      ? "id,title,summary,url,source,tier,company,location,kind,deadline,published,image,logo"
      : table === "school_news"
        ? "id,title,summary,url,source,tier,school_code,school,kind,published,image,logo"
        : "id,title,summary,url,source,tier,published,image,logo";
    const row = await selectOne(env, table, id, columns);
    if (!row) return null;
    const facts = [];
    if (table === "jobs") {
      facts.push(cleanText(row.company, 100), cleanText(row.location, 100));
      if (row.deadline) facts.push(`Closes ${fmtDate(row.deadline)}`);
    } else {
      facts.push(cleanText(row.school || row.school_code, 100), cleanText(row.source, 100));
    }
    if (row.summary) facts.push(cleanText(row.summary, 190));
    const meta = titleDescription(row.title, facts.filter(Boolean).join(" · "), table === "jobs" ? "Job opportunity" : "ScholarHub update");
    const card = await publicCardUrl(env, table, id);
    const itemRef = `${table}:${id}`;
    return {
      ...meta,
      image: card || publicImage(row.image) || publicImage(row.logo) || DEFAULT_IMAGE,
      imageAlt: cleanText(row.title, 160),
      target: `${SITE_ORIGIN}/?n=${encodeURIComponent(itemRef)}`,
      url: shareUrl,
      kind: table === "jobs" ? "Job opportunity" : table === "tech_news" ? "Tech update" : "School news",
    };
  }

  if (kind === "forum") {
    const row = await loadForumTopic(env, id);
    if (!row) return null;
    const board = BOARD_LABELS[row.board] || "Student Forum";
    const replies = Number(row.replies_count || 0);
    const details = [board, row.author_name ? `Started by @${cleanText(row.author_name, 40)}` : "", `${replies} ${replies === 1 ? "reply" : "replies"}`, cleanText(row.body, 175)]
      .filter(Boolean).join(" · ");
    const meta = titleDescription(row.title, details, "Forum discussion");
    return {
      ...meta,
      image: row.media_id ? `${SITE_ORIGIN}/share/image/forum/${encodeURIComponent(id)}` : DEFAULT_IMAGE,
      imageAlt: row.media_id ? `Question photo attached to ${cleanText(row.title, 120)}` : "ScholarHub Forum",
      target: `${SITE_ORIGIN}/app/?forum=${encodeURIComponent(id)}`,
      url: shareUrl,
      kind: board,
    };
  }

  if (kind === "cbt") {
    const row = await selectOne(env, "cbt_sessions", id,
      "id,exam,school,subject,starts_at,duration_min,n_questions,leaderboard,has_password,active", { active: "eq.true" });
    if (!row) return null;
    const exam = EXAM_LABELS[String(row.exam || "").toUpperCase()] || "Scheduled CBT";
    const subject = cleanText(row.subject, 120) || "CBT practice";
    const school = cleanText(row.school, 120);
    const facts = [exam, school, fmtDateTime(row.starts_at), `${Number(row.n_questions || 0)} questions`, `${Number(row.duration_min || 0)} minutes`];
    if (row.leaderboard) facts.push("Leaderboard");
    if (row.has_password) facts.push("Password required · no password is shared");
    const meta = titleDescription(`${subject} — ${exam}`, facts.filter(Boolean).join(" · "), "Scheduled CBT practice");
    const card = await publicCardUrl(env, "cbt", id);
    const target = new URL("/app/", SITE_ORIGIN);
    target.searchParams.set("cbt", String(row.exam || "JAMB").toUpperCase());
    if (school) target.searchParams.set("school", row.school);
    return {
      ...meta,
      image: card || DEFAULT_IMAGE,
      imageAlt: `${exam} · ${subject}`,
      target: target.toString(),
      url: shareUrl,
      kind: "Scheduled CBT",
    };
  }

  return null;
}

function metaPage(meta) {
  const target = html(meta.target);
  const image = html(meta.image || DEFAULT_IMAGE);
  const title = html(meta.title);
  const description = html(meta.description);
  const alt = html(meta.imageAlt || meta.title);
  const scriptTarget = JSON.stringify(meta.target).replace(/</g, "\\u003c");
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><meta name="description" content="${description}"><meta name="robots" content="noindex,nofollow"><link rel="canonical" href="${html(meta.url)}"><meta property="og:type" content="website"><meta property="og:site_name" content="ScholarHub"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${html(meta.url)}"><meta property="og:image" content="${image}"><meta property="og:image:secure_url" content="${image}"><meta property="og:image:alt" content="${alt}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${image}"><meta name="twitter:image:alt" content="${alt}"><meta name="theme-color" content="#0b1a3a"><style>html{background:#08142e}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;box-sizing:border-box;background:radial-gradient(800px 400px at 90% 10%,#12376b,#08142e 65%);font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a}.card{width:min(100%,760px);overflow:hidden;border-radius:22px;background:#fff;box-shadow:0 24px 70px #02061788}.hero{display:block;width:100%;max-height:390px;object-fit:cover;background:#e2e8f0}.copy{padding:24px}.brand{font-size:13px;font-weight:900;letter-spacing:.05em;text-transform:uppercase;color:#0369a1}.kind{display:inline-block;margin:12px 0 4px;padding:4px 10px;border-radius:99px;background:#e0f2fe;color:#075985;font-size:12px;font-weight:800}.title{margin:4px 0 10px;font-size:clamp(22px,4vw,34px);line-height:1.18}.desc{margin:0 0 18px;color:#475569}.open{display:inline-block;border-radius:12px;padding:12px 18px;background:#0284c7;color:#fff;text-decoration:none;font-weight:850}.foot{margin-top:16px;color:#64748b;font-size:12px}</style></head><body><main class="card">${meta.image ? `<img class="hero" src="${image}" alt="${alt}">` : ""}<div class="copy"><div class="brand">ScholarHub</div><div class="kind">${html(meta.kind || "Shared update")}</div><h1 class="title">${html(cleanText(meta.title.replace(/\s\|\sScholarHub$/, ""), 180))}</h1><p class="desc">${description}</p><a class="open" href="${target}">Open on ScholarHub ↗</a><div class="foot">Shared from the ScholarHub website</div></div></main><script>setTimeout(()=>location.replace(${scriptTarget}),180)</script></body></html>`;
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
}

async function forumImageResponse(env, id, request) {
  const topic = await loadForumTopic(env, id);
  if (!topic || !topic.media_id) return new Response(null, { status: 404 });
  const media = await selectOne(env, "forum_media", String(topic.media_id), "id,data_url");
  if (!media || typeof media.data_url !== "string") return new Response(null, { status: 404 });
  const match = media.data_url.match(/^data:image\/(jpeg|webp|png);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return new Response(null, { status: 404 });
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Response(request.method === "HEAD" ? null : bytes, {
    status: 200,
    headers: {
      "Content-Type": `image/${match[1]}`,
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function notFound() {
  return new Response("Share link not found.", { status: 404, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "share") return notFound();

    if (parts[1] === "image" && parts[2] === "forum" && validId(parts[3])) {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
      try { return await forumImageResponse(env, parts[3], request); }
      catch (e) { return notFound(); }
    }

    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });

    let kind = "", table = "", id = "";
    if (parts[1] === "s" && validId(parts[2])) { kind = "s"; id = parts[2]; }
    else if (parts[1] === "n" && ["jobs", "school_news", "tech_news"].includes(parts[2]) && validId(parts[3])) { kind = "n"; table = parts[2]; id = parts[3]; }
    else if (parts[1] === "forum" && validId(parts[2])) { kind = "forum"; id = parts[2]; }
    else if (parts[1] === "cbt" && validId(parts[2])) { kind = "cbt"; id = parts[2]; }
    else return notFound();

    try {
      const meta = await getShareMetadata(env, kind, table, id, url.toString());
      if (!meta) return notFound();
      const ua = request.headers.get("user-agent") || "";
      if (SOCIAL_CRAWLER_RE.test(ua)) return request.method === "HEAD" ? new Response(null, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }) : metaPage(meta);
      return new Response(null, {
        status: 302,
        headers: {
          Location: meta.target,
          "Cache-Control": "no-store",
          "Vary": "User-Agent",
          "Referrer-Policy": "strict-origin-when-cross-origin",
        },
      });
    } catch (error) {
      return new Response("Share preview is temporarily unavailable.", {
        status: 503,
        headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
      });
    }
  },
};
