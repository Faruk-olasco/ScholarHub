/* Website-only Watch: a rolling YouTube RSS archive plus optional manual links, shuffled per visitor. */
(function () {
  "use strict";

  const starterClips = [
    {
      id: "robot-phone-agents", platform: "YouTube", provider: "youtube", embedId: "e-cbY032V2A",
      url: "https://www.youtube.com/shorts/e-cbY032V2A", title: "This Robot Lets AI Agents Control Real Smartphones!",
      creator: "Techie Sapien · demo credit @uncover.robotics", category: "ai", duration: "0:07",
      summary: "A quick demo of AI agents operating a real smartphone. The channel credits the original robot demo to @uncover.robotics."
    },
    {
      id: "nasa-exominer", platform: "YouTube", provider: "youtube", embedId: "pjhFe1sHMtg",
      url: "https://www.youtube.com/shorts/pjhFe1sHMtg", title: "NASA's Planet Hunting AI Tool",
      creator: "NASA's Ames Research Center", category: "science", duration: "1:25",
      summary: "NASA explains how ExoMiner++ uses machine learning to help identify exoplanets in mission data."
    },
    {
      id: "nasa-ai-technology", platform: "YouTube", provider: "youtube", embedId: "LRJiY3r4liQ",
      url: "https://www.youtube.com/shorts/LRJiY3r4liQ", title: "AI Use in NASA Technology",
      creator: "Learn With NASA", category: "ai", duration: "0:40",
      summary: "A short look at how NASA uses AI to inspect spacesuit gloves and support future lunar missions."
    },
    {
      id: "nasa-icenode", platform: "YouTube", provider: "youtube", embedId: "rBplwDNwKDw",
      url: "https://www.youtube.com/shorts/rBplwDNwKDw", title: "IceNode: JPL's Autonomous Underwater Robots",
      creator: "NASA Jet Propulsion Laboratory", category: "science", duration: "0:42",
      summary: "Meet NASA JPL's prototype robot designed to explore beneath Antarctic ice shelves and measure changing ice."
    },
    {
      id: "science-gifts", platform: "TikTok", provider: "tiktok", embedId: "7572281980381957407",
      url: "https://www.tiktok.com/@jadroppingscience/video/7572281980381957407", title: "4 Cool Gifts for Science Lovers!",
      creator: "JaDropping Science", category: "gadgets", duration: "1:37",
      summary: "Four playful science gadgets, including an Air Zooka, solar magnetic levitation, a spinning display and a wind tunnel."
    },
    {
      id: "indoor-tornado", platform: "TikTok", provider: "tiktok", embedId: "7493699097526897950",
      url: "https://www.tiktok.com/@kylekruegerr/video/7493699097526897950", title: "An Indoor Tornado Machine",
      creator: "Kyle Krueger", category: "gadgets", duration: "1:00",
      summary: "A compact vortex demonstration makes a visible tornado indoors."
    }
  ];

  const BATCH_SIZE = 12;
  const FEED_PATH = "/api/watch/feed";
  const IMPORT_PATH = "/api/watch/admin/import";
  const RSS_SYNC_PATH = "/api/watch/admin/sync-youtube";
  const API_BASE = String(window.WATCH_API_BASE || "").replace(/\/+$/, "");
  const apiUrl = (path) => API_BASE ? API_BASE + path : new URL(path, location.origin).toString();
  const FEED_CACHE_KEY = "scholarhub:watch:feed:v1";
  const FEED_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  const FEED_CACHE_ITEM_LIMIT = 500;
  const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
  const TIKTOK_ID_RE = /^\d{15,22}$/;
  const categoryNames = { ai: "AI & apps", gadgets: "Gadgets & inventions", science: "Tech & science" };
  const filterOptions = [
    { id: "all", label: "For You" },
    { id: "youtube", label: "YouTube" },
    { id: "tiktok", label: "TikTok" }
  ];

  let activeFilter = "all";
  let playerObserver = null;
  let playerPreloadObserver = null;
  let feedContainer = null;
  let feedItems = starterClips.slice();
  let feedMode = "starter";
  let feedLoading = false;
  let uploadBusy = false;
  let visibleCount = BATCH_SIZE;
  let feedLastRssSyncAt = "";
  let feedSourceCounts = { youtube: 0, tiktok: 0 };
  let rssChannelStatus = { configured: 40, succeeded: 0, failed: 0 };
  let feedNotice = "";
  let feedRequestSequence = 0;

  function escapeHTML(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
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

  function normalizeVideoUrl(rawUrl, metadata) {
    const raw = String(rawUrl || "").trim();
    if (!raw || raw.length > 2048) return null;
    let parsed;
    try { parsed = new URL(raw); }
    catch (error) { return null; }
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    let provider = "";
    let embedId = "";
    let originalUrl = "";

    if (host === "youtu.be") {
      provider = "youtube";
      embedId = parsed.pathname.split("/").filter(Boolean)[0] || "";
    } else if (["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"].includes(host)) {
      provider = "youtube";
      embedId = parsed.searchParams.get("v") || "";
      if (!embedId) {
        const parts = parsed.pathname.split("/").filter(Boolean);
        const marker = parts.findIndex((part) => ["shorts", "embed", "live", "v"].includes(part.toLowerCase()));
        if (marker >= 0) embedId = parts[marker + 1] || "";
      }
    } else if (host === "tiktok.com" || host === "m.tiktok.com") {
      provider = "tiktok";
      const direct = parsed.pathname.match(/\/@([A-Za-z0-9._-]+)\/video\/(\d{15,22})/i);
      const player = parsed.pathname.match(/\/(?:player\/v1|embed\/v2)\/(\d{15,22})/i);
      const generic = parsed.pathname.match(/\/video\/(\d{15,22})/i);
      if (direct) {
        embedId = direct[2];
        originalUrl = `https://www.tiktok.com/@${encodeURIComponent(direct[1])}/video/${embedId}`;
      } else if (player) {
        embedId = player[1];
        originalUrl = `https://www.tiktok.com/player/v1/${embedId}`;
      } else if (generic) {
        embedId = generic[1];
        originalUrl = `https://www.tiktok.com/player/v1/${embedId}`;
      }
    }

    if (provider === "youtube" && !YOUTUBE_ID_RE.test(embedId)) return null;
    if (provider === "tiktok" && !TIKTOK_ID_RE.test(embedId)) return null;
    if (!provider) return null;
    if (provider === "youtube") originalUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(embedId)}`;

    const meta = metadata || {};
    const categoryRaw = String(meta.category || "").toLowerCase();
    const category = Object.prototype.hasOwnProperty.call(categoryNames, categoryRaw) ? categoryRaw : "mix";
    return {
      id: `${provider}-${embedId}`,
      provider,
      platform: provider === "youtube" ? "YouTube" : "TikTok",
      embedId,
      url: originalUrl,
      title: cleanText(meta.title, 180),
      creator: cleanText(meta.creator || meta.channel, 120),
      category,
      duration: cleanText(meta.duration, 24),
      summary: cleanText(meta.summary, 300)
    };
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    const input = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < input.length; i++) {
      const char = input[i];
      if (char === '"') {
        if (quoted && input[i + 1] === '"') { field += '"'; i++; }
        else quoted = !quoted;
      } else if (char === "," && !quoted) {
        row.push(field.trim()); field = "";
      } else if ((char === "\n" || char === "\r") && !quoted) {
        if (char === "\r" && input[i + 1] === "\n") i++;
        row.push(field.trim());
        if (row.some((cell) => cell.trim())) rows.push(row);
        row = []; field = "";
      } else field += char;
    }
    row.push(field.trim());
    if (row.some((cell) => cell.trim())) rows.push(row);
    return rows;
  }

  function parseBulkText(text) {
    const rows = parseCsv(text);
    if (!rows.length) return { clips: [], invalidCount: 0, duplicateCount: 0, rowCount: 0 };
    const headerNames = rows[0].map((value) => value.toLowerCase().trim().replace(/[\s-]+/g, "_"));
    const urlAliases = ["url", "link", "video_url", "video", "video_link", "post_url"];
    const hasHeader = headerNames.some((name) => urlAliases.includes(name));
    const indexes = {};
    if (hasHeader) {
      headerNames.forEach((name, index) => {
        if (urlAliases.includes(name)) indexes.url = index;
        if (["title", "name"].includes(name)) indexes.title = index;
        if (["creator", "channel", "account"].includes(name)) indexes.creator = index;
        if (["category", "topic"].includes(name)) indexes.category = index;
        if (["summary", "description"].includes(name)) indexes.summary = index;
        if (name === "duration") indexes.duration = index;
      });
    }
    const dataRows = hasHeader ? rows.slice(1) : rows;
    const clips = [];
    const seen = new Set();
    let invalidCount = 0;
    let duplicateCount = 0;
    let rowCount = 0;

    dataRows.forEach((cells) => {
      if (cells.length === 1 && /^\s*#/.test(cells[0])) return;
      rowCount++;
      const urlIndex = hasHeader ? indexes.url : Math.max(0, cells.findIndex((cell) => /^https?:\/\//i.test(cell.trim())));
      const rawUrl = cells[urlIndex] || "";
      const metadata = {};
      ["title", "creator", "category", "summary", "duration"].forEach((key) => {
        const index = hasHeader ? indexes[key] : ({ title: urlIndex + 1, creator: urlIndex + 2, category: urlIndex + 3, summary: urlIndex + 4, duration: urlIndex + 5 })[key];
        if (index != null && index >= 0 && cells[index]) metadata[key] = cells[index];
      });
      const clip = normalizeVideoUrl(rawUrl, metadata);
      if (!clip) { invalidCount++; return; }
      if (seen.has(clip.id)) { duplicateCount++; return; }
      seen.add(clip.id);
      clips.push(clip);
    });
    return { clips, invalidCount, duplicateCount, rowCount };
  }

  function shuffle(items) {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function saveFeedCache() {
    try {
      const cache = {
        version: 1,
        savedAt: Date.now(),
        items: feedItems.slice(0, FEED_CACHE_ITEM_LIMIT),
        lastRssSyncAt: feedLastRssSyncAt,
        sourceCounts: feedSourceCounts,
        rssChannels: rssChannelStatus
      };
      window.localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(cache));
    } catch (error) {}
  }

  function loadFeedCache() {
    try {
      const raw = window.localStorage.getItem(FEED_CACHE_KEY);
      if (!raw) return false;
      const cache = JSON.parse(raw);
      if (!cache || cache.version !== 1 || !Array.isArray(cache.items)) return false;
      if (!Number.isFinite(Number(cache.savedAt)) || Date.now() - Number(cache.savedAt) > FEED_CACHE_MAX_AGE_MS) return false;
      const items = cache.items.slice(0, FEED_CACHE_ITEM_LIMIT).map(normalizeStoredClip).filter(Boolean);
      if (!items.length) return false;
      feedItems = shuffle(items);
      feedMode = "daily";
      const counts = items.reduce((result, clip) => {
        result[clip.provider] = (result[clip.provider] || 0) + 1;
        return result;
      }, { youtube: 0, tiktok: 0 });
      const sourceCounts = cache.sourceCounts && typeof cache.sourceCounts === "object" ? cache.sourceCounts : counts;
      feedSourceCounts = {
        youtube: Math.max(0, Number(sourceCounts.youtube) || counts.youtube),
        tiktok: Math.max(0, Number(sourceCounts.tiktok) || counts.tiktok)
      };
      const channels = cache.rssChannels && typeof cache.rssChannels === "object" ? cache.rssChannels : {};
      rssChannelStatus = {
        configured: Math.max(1, Number(channels.configured) || 40),
        succeeded: Math.max(0, Number(channels.succeeded) || 0),
        failed: Math.max(0, Number(channels.failed) || 0)
      };
      feedLastRssSyncAt = cleanText(cache.lastRssSyncAt, 40);
      feedNotice = "";
      visibleCount = BATCH_SIZE;
      return true;
    } catch (error) {
      return false;
    }
  }

  function preconnectWatchOrigins() {
    if (typeof document === "undefined" || !document.head || typeof document.createElement !== "function") return;
    ["https://www.youtube-nocookie.com", "https://i.ytimg.com", "https://www.tiktok.com"].forEach((origin, index) => {
      const id = `watch-preconnect-${index}`;
      if (document.getElementById && document.getElementById(id)) return;
      const link = document.createElement("link");
      link.id = id;
      link.rel = "preconnect";
      link.href = origin;
      link.crossOrigin = "anonymous";
      document.head.appendChild(link);
    });
  }

  function normalizeStoredClip(raw) {
    if (!raw || typeof raw !== "object") return null;
    const provider = String(raw.provider || "").toLowerCase();
    const embedId = String(raw.embedId || "");
    if (provider === "youtube" && !YOUTUBE_ID_RE.test(embedId)) return null;
    if (provider === "tiktok" && !TIKTOK_ID_RE.test(embedId)) return null;
    if (provider !== "youtube" && provider !== "tiktok") return null;
    const categoryRaw = String(raw.category || "").toLowerCase();
    const category = Object.prototype.hasOwnProperty.call(categoryNames, categoryRaw) ? categoryRaw : "mix";
    const parsed = normalizeVideoUrl(raw.url, {
      title: raw.title, creator: raw.creator, category, duration: raw.duration, summary: raw.summary
    });
    if (!parsed || parsed.embedId !== embedId || parsed.provider !== provider) return null;
    return parsed;
  }

  function poolForFilter() {
    if (activeFilter === "all") return feedItems;
    return feedItems.filter((clip) => clip.provider === activeFilter);
  }

  function visibleStatus() {
    if (feedNotice) return feedNotice;
    if (feedLoading) return "Finding your next Short…";
    if (feedMode === "daily") {
      if (Number(rssChannelStatus.failed || 0) > 0) return "A few channels couldn’t refresh. Your feed is still here.";
      return feedLastRssSyncAt ? `Updated ${formatDateTime(feedLastRssSyncAt)}` : "Your feed is ready.";
    }
    return "A few picks while your feed gets ready.";
  }

  function formatDateTime(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    try { return date.toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); }
    catch (error) { return date.toISOString().slice(0, 16).replace("T", " "); }
  }

  function playerUrl(clip, autoplay) {
    if (clip.provider === "youtube") {
      const params = new URLSearchParams({ autoplay: autoplay ? "1" : "0", controls: "1", playsinline: "1", rel: "1", enablejsapi: "1" });
      if (autoplay) params.set("mute", "1");
      if (location.protocol === "http:" || location.protocol === "https:") params.set("origin", location.origin);
      return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(clip.embedId)}?${params.toString()}`;
    }
    const params = new URLSearchParams({ autoplay: autoplay ? "1" : "0", controls: "1", music_info: "1", description: "1", rel: "1" });
    return `https://www.tiktok.com/player/v1/${encodeURIComponent(clip.embedId)}?${params.toString()}`;
  }

  function playerMarkup(clip, index) {
    const title = clip.title || `${clip.platform} short video`;
    const frameTitle = `${title} by ${clip.creator || "the original creator"} on ${clip.platform}`;
    const poster = clip.provider === "youtube"
      ? `<img class="watch-player-poster" src="https://i.ytimg.com/vi/${encodeURIComponent(clip.embedId)}/hqdefault.jpg" loading="${index === 0 ? "eager" : "lazy"}" alt="" data-watch-poster>`
      : `<div class="watch-player-poster watch-player-poster-fallback" aria-hidden="true"><span>${escapeHTML(clip.platform)}</span></div>`;
    return `<div class="watch-player watch-player-${escapeHTML(clip.provider)} watch-player-pending" data-watch-player data-watch-provider="${escapeHTML(clip.provider)}" data-watch-id="${escapeHTML(clip.embedId)}" data-watch-title="${escapeHTML(frameTitle)}">
      ${poster}
      <button type="button" class="watch-player-load" data-watch-load-player aria-label="Play ${escapeHTML(title)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg><span>Play</span>
      </button>
    </div>`;
  }

  function mountPlayer(player, autoplay) {
    if (!player || !player.dataset || typeof document === "undefined") return null;
    let iframe = player.querySelector("iframe[data-watch-provider]");
    const clip = { provider: player.dataset.watchProvider, embedId: player.dataset.watchId };
    if (!clip.provider || !clip.embedId) return null;
    if (iframe) {
      if (autoplay && iframe.dataset.watchAutoplay !== "true") {
        iframe.dataset.watchAutoplay = "true";
        iframe.src = playerUrl(clip, true);
      }
      return iframe;
    }
    iframe = document.createElement("iframe");
    iframe.src = playerUrl(clip, !!autoplay);
    iframe.title = player.dataset.watchTitle || "Short video player";
    iframe.dataset.watchProvider = clip.provider;
    iframe.dataset.watchAutoplay = autoplay ? "true" : "false";
    iframe.loading = "eager";
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");
    iframe.setAttribute("allowfullscreen", "");
    iframe.addEventListener("load", () => player.classList.add("watch-player-ready"), { once: true });
    player.appendChild(iframe);
    player.classList.remove("watch-player-pending");
    return iframe;
  }

  async function shareVideo(button) {
    const url = button && button.dataset ? String(button.dataset.watchUrl || "") : "";
    if (!url) return;
    const title = button.dataset.watchTitle || "Short video";
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title, url });
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(url);
        const label = button.querySelector("[data-watch-share-label]");
        if (label) {
          const originalText = label.textContent;
          label.textContent = "Copied";
          window.setTimeout(() => { label.textContent = originalText; }, 1500);
        }
        return;
      }
    } catch (error) {
      if (error && error.name === "AbortError") return;
    }
    try { window.open(url, "_blank", "noopener,noreferrer"); } catch (error) {}
  }

  function clipMarkup(clip, index) {
    const title = clip.title || `${clip.platform} short video`;
    const category = categoryNames[clip.category] || "Daily mix";
    const detail = clip.duration ? `<span class="watch-duration"> · ${escapeHTML(clip.duration)}</span>` : "";
    const actionLabel = `Open original on ${clip.platform}`;
    return `<article class="watch-reel" aria-label="${escapeHTML(title)}">
      <div class="watch-reel-stage">
        ${playerMarkup(clip, index)}
        <div class="watch-shorts-actions" role="group" aria-label="Video actions">
          <a class="watch-shorts-action" href="${escapeHTML(clip.url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" aria-label="Open ${escapeHTML(clip.platform)} to like this video" title="Like on ${escapeHTML(clip.platform)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 21h4V9H1v12zM23 10c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z"/></svg>
            <span>Like</span>
          </a>
          <a class="watch-shorts-action" href="${escapeHTML(clip.url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" aria-label="Open ${escapeHTML(clip.platform)} to read comments" title="Comments on ${escapeHTML(clip.platform)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 6h-2v9H5v2c0 .55.45 1 1 1h11l4 4V7c0-.55-.45-1-1-1zM17 12V3c0-.55-.45-1-1-1H3c-.55 0-1 .45-1 1v14l4-4h10c.55 0 1-.45 1-1z"/></svg>
            <span>Comments</span>
          </a>
          <button type="button" class="watch-shorts-action" data-watch-share data-watch-url="${escapeHTML(clip.url)}" data-watch-title="${escapeHTML(title)}" aria-label="Share video">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7a3.4 3.4 0 0 0 0-1.39l7.05-4.11A3 3 0 1 0 15 5c0 .23.03.46.08.68L8.03 9.79a3 3 0 1 0 0 4.42l7.12 4.16c-.05.2-.07.41-.07.63a2.92 2.92 0 1 0 2.92-2.92z"/></svg>
            <span data-watch-share-label>Share</span>
          </button>
          <a class="watch-shorts-action" href="${escapeHTML(clip.url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" aria-label="${escapeHTML(actionLabel)}" title="Open original video">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3h7v7h-2V6.41l-9.29 9.3-1.42-1.42L17.59 5H14V3zM5 5h6V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6h-2v6H5V5z"/></svg>
            <span>Open</span>
          </a>
        </div>
      </div>
      <aside class="watch-reel-info">
        <div class="watch-reel-tags"><span class="watch-category">${escapeHTML(category)}</span><span class="watch-platform">${escapeHTML(clip.platform)}${detail}</span></div>
        <h2 class="watch-title">${escapeHTML(title)}</h2>
        ${clip.summary ? `<p class="watch-summary">${escapeHTML(clip.summary)}</p>` : ""}
        <div class="watch-attribution">By <strong>${escapeHTML(clip.creator || `${clip.platform} creator`)}</strong></div>
      </aside>
    </article>`;
  }

  function moreTileMarkup(remaining) {
    if (remaining <= 0) return "";
    if (typeof IntersectionObserver === "undefined") {
      return `<section class="watch-more-tile" data-watch-more-tile aria-label="More videos"><button type="button" class="watch-more-button" data-watch-more>Keep watching</button></section>`;
    }
    return `<section class="watch-more-tile" data-watch-more-tile role="status" aria-label="Loading more Shorts"><span class="watch-infinite-spinner" aria-hidden="true"></span><span class="watch-more-label">Keep scrolling for more</span></section>`;
  }

  function starterStatusClass() {
    if (feedLoading) return "watch-status watch-status-loading";
    return feedMode === "daily" ? "watch-status watch-status-live" : "watch-status watch-status-fallback";
  }

  function pausePlayer(frame) {
    if (!frame || !frame.contentWindow) return;
    try {
      if (frame.dataset.watchProvider === "youtube") {
        frame.contentWindow.postMessage(JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), "*");
      } else if (frame.dataset.watchProvider === "tiktok") {
        frame.contentWindow.postMessage({ "x-tiktok-player": true, type: "pause", value: "" }, "*");
      }
    } catch (error) {}
  }

  function canRender(container) {
    if (!container || !container.classList) return false;
    if (typeof document === "undefined" || !document.body || !document.body.classList) return true;
    return document.body.classList.contains("mode-watch") && container.classList.contains("watch-feed");
  }

  function observeFeed(container) {
    if (playerObserver) playerObserver.disconnect();
    if (playerPreloadObserver) playerPreloadObserver.disconnect();
    const rail = container.querySelector(".watch-rail");
    if (!rail) return;
    if (typeof IntersectionObserver === "undefined") {
      mountPlayer(container.querySelector(".watch-player[data-watch-player]"), false);
      return;
    }
    playerObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.target.matches && entry.target.matches("[data-watch-more-tile]")) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.2) loadNextBatch(container);
          return;
        }
        if (entry.intersectionRatio < 0.55) entry.target.querySelectorAll("iframe[data-watch-provider]").forEach(pausePlayer);
      });
    }, { root: rail, threshold: [0, 0.2, 0.55, 1] });
    container.querySelectorAll(".watch-reel, [data-watch-more-tile]").forEach((node) => playerObserver.observe(node));

    const preloadPixels = Math.max(320, Math.round(rail.clientHeight * 0.65));
    playerPreloadObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting || !entry.target.querySelector) return;
        mountPlayer(entry.target.querySelector(".watch-player[data-watch-player]"), false);
      });
    }, { root: rail, rootMargin: `${preloadPixels}px 0px`, threshold: 0 });
    container.querySelectorAll(".watch-reel").forEach((node) => playerPreloadObserver.observe(node));
  }

  function render(container, options) {
    if (!container) return;
    const settings = options || {};
    feedContainer = container;
    const newVisit = !container.classList.contains("watch-feed");
    const previousRail = container.querySelector(".watch-rail");
    const previousScrollTop = previousRail ? previousRail.scrollTop : 0;
    const previousAdmin = container.querySelector(".watch-admin");
    const keepAdminOpen = !!(previousAdmin && previousAdmin.open);
    if (playerObserver) playerObserver.disconnect();
    if (playerPreloadObserver) playerPreloadObserver.disconnect();
    if (newVisit) {
      activeFilter = "all";
      visibleCount = BATCH_SIZE;
      feedNotice = "";
      if (!loadFeedCache() && feedMode === "daily") feedItems = shuffle(feedItems);
      preconnectWatchOrigins();
    }

    const allFiltered = poolForFilter();
    const shown = allFiltered.slice(0, visibleCount);
    const filterMarkup = filterOptions.map((option) => {
      const selected = option.id === activeFilter;
      return `<button type="button" class="watch-filter${selected ? " on" : ""}" data-watch-filter="${option.id}" aria-pressed="${selected}">${option.label}</button>`;
    }).join("");
    const heroMeta = feedMode === "daily" ? "Fresh picks · shuffled for you" : "YouTube · TikTok";
    const railContent = shown.length
      ? shown.map((clip, index) => clipMarkup(clip, index)).join("")
      : '<div class="watch-empty">No videos match this filter. Try another platform.</div>';
    const remaining = Math.max(0, allFiltered.length - shown.length);

    container.classList.add("watch-feed");
    container.innerHTML = `
      <section class="watch-hero" aria-labelledby="watchHeading">
        <div class="watch-hero-copy">
          <div class="watch-kicker">ScholarHub · Watch</div>
          <h1 id="watchHeading">Shorts</h1>
          <p>Swipe or scroll to find your next short video.</p>
          <div class="watch-hero-meta">${escapeHTML(heroMeta)}</div>
        </div>
        <div class="watch-hero-actions">
          <button type="button" class="watch-refresh" data-watch-refresh ${feedLoading ? "disabled" : ""}>↻ Refresh</button>
          <button type="button" class="watch-exit" data-watch-exit>← Back</button>
        </div>
      </section>
      <p class="${starterStatusClass()}" aria-live="polite">${escapeHTML(visibleStatus())}</p>
      <div class="watch-filters" role="group" aria-label="Filter Watch videos">${filterMarkup}</div>
      <div class="watch-rail" role="region" aria-label="Short video feed" tabindex="0">${railContent}${moreTileMarkup(remaining)}</div>
      <details class="watch-admin">
        <summary>Admin · Add TikTok links / refresh YouTube</summary>
        <div class="watch-admin-body">
          <p>YouTube videos arrive automatically from approved public channel feeds. To add TikTok clips, paste full post URLs or upload a TXT/CSV file with columns <code>url,title,creator,category</code>. A new import replaces the previous manual set. Duplicate video IDs are removed; expand short TikTok redirect URLs first.</p>
          <label class="watch-admin-label">Choose a text or CSV file <input type="file" accept=".txt,.csv,text/plain,text/csv" data-watch-file></label>
          <label class="watch-admin-label">Or paste manual video links <textarea rows="7" spellcheck="false" placeholder="https://www.tiktok.com/@creator/video/1234567890123456789" data-watch-urls></textarea></label>
          <label class="watch-admin-label">Admin token <input type="password" autocomplete="off" placeholder="Paste the private Cloudflare WATCH_ADMIN_TOKEN" data-watch-token></label>
          <div class="watch-admin-actions"><button type="button" class="watch-admin-check" data-watch-check>Check links</button><button type="button" class="watch-admin-upload" data-watch-upload>Save manual links</button><button type="button" class="watch-admin-check" data-watch-rss-sync>Run YouTube RSS sync now</button></div>
          <p class="watch-admin-status" data-watch-admin-status aria-live="polite">The token is sent over HTTPS for an admin action only and is not saved in browser storage.</p>
        </div>
      </details>
      <p class="watch-note">Fresh YouTube videos are collected from public channel feeds and shuffled for each visit. TikTok clips can be added manually. Videos play from their original platforms and may be unavailable if removed, private, region-restricted, or embedding is disabled.</p>`;
    const adminPanel = container.querySelector(".watch-admin");
    if (adminPanel && keepAdminOpen) adminPanel.open = true;

    container.querySelectorAll("[data-watch-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        activeFilter = button.dataset.watchFilter;
        visibleCount = BATCH_SIZE;
        render(container);
      });
    });
    container.querySelectorAll("[data-watch-refresh]").forEach((button) => {
      button.addEventListener("click", () => loadDailyPool(container, true));
    });
    container.querySelectorAll("[data-watch-more]").forEach((button) => {
      button.addEventListener("click", () => loadNextBatch(container));
    });
    container.querySelectorAll("[data-watch-share]").forEach((button) => {
      button.addEventListener("click", () => { void shareVideo(button); });
    });
    container.querySelectorAll("[data-watch-load-player]").forEach((button) => {
      button.addEventListener("click", () => {
        const player = button.closest(".watch-player[data-watch-player]");
        mountPlayer(player, true);
      });
    });
    container.querySelectorAll("[data-watch-poster]").forEach((image) => {
      image.addEventListener("error", () => { image.hidden = true; }, { once: true });
    });
    container.querySelectorAll("[data-watch-exit]").forEach((button) => {
      button.addEventListener("click", () => {
        const allTab = document.querySelector('.tabs [data-tab="all"]');
        if (allTab) allTab.click();
      });
    });
    bindAdminForm(container);

    const rail = container.querySelector(".watch-rail");
    if (settings.resetScroll && rail) rail.scrollTop = 0;
    else if (settings.preserveScroll && rail) rail.scrollTop = previousScrollTop;
    observeFeed(container);
    if (newVisit) void loadDailyPool(container, false);
  }

  async function fetchPool() {
    const response = await fetch(apiUrl(FEED_PATH), {
      method: "GET", cache: "no-store", credentials: "omit", headers: { Accept: "application/json" }
    });
    let data = {};
    try { data = await response.json(); } catch (error) {}
    if (!response.ok) throw new Error(String(data.error || "feed_unavailable"));
    if (!data || !Array.isArray(data.items)) throw new Error("invalid_feed_response");
    return data;
  }

  function applyFeedPayload(data) {
    const unique = [];
    const seen = new Set();
    data.items.forEach((raw) => {
      const clip = normalizeStoredClip(raw);
      if (!clip || seen.has(clip.id)) return;
      seen.add(clip.id);
      unique.push(clip);
    });
    const actualCounts = unique.reduce((counts, clip) => {
      counts[clip.provider] = (counts[clip.provider] || 0) + 1;
      return counts;
    }, { youtube: 0, tiktok: 0 });
    const sourceCounts = data.sourceCounts && typeof data.sourceCounts === "object" ? data.sourceCounts : actualCounts;
    feedSourceCounts = {
      youtube: Math.max(0, Number(sourceCounts.youtube) || 0),
      tiktok: Math.max(0, Number(sourceCounts.tiktok) || 0)
    };
    const rssChannels = data.rssChannels && typeof data.rssChannels === "object" ? data.rssChannels : {};
    rssChannelStatus = {
      configured: Math.max(1, Number(rssChannels.configured) || 40),
      succeeded: Math.max(0, Number(rssChannels.succeeded) || 0),
      failed: Math.max(0, Number(rssChannels.failed) || 0)
    };
    feedLastRssSyncAt = cleanText(data.lastRssSyncAt, 40);
    const hasSavedFeed = feedMode === "daily" && feedItems.length > 0;
    if (unique.length) {
      feedItems = shuffle(unique);
      feedMode = "daily";
      feedNotice = "";
      saveFeedCache();
    } else if (hasSavedFeed) {
      feedNotice = "Showing your recent feed while we look for fresh videos.";
    } else {
      feedItems = starterClips.slice();
      feedMode = "starter";
      feedNotice = "More Shorts are on the way. Check back in a little while.";
    }
    visibleCount = BATCH_SIZE;
  }

  async function loadDailyPool(container, userRefresh) {
    if (feedLoading) return;
    feedLoading = true;
    feedNotice = userRefresh ? "Looking for something new…" : "Finding your next Short…";
    const sequence = ++feedRequestSequence;
    if (canRender(container)) render(container, { preserveScroll: true });
    try {
      const data = await fetchPool();
      if (sequence !== feedRequestSequence) return;
      applyFeedPayload(data);
    } catch (error) {
      if (sequence !== feedRequestSequence) return;
      if (feedMode !== "daily") {
        feedItems = starterClips.slice();
        feedNotice = "Couldn’t load the full feed. Showing a few picks for now; try Refresh again soon.";
      } else feedNotice = "Couldn’t refresh right now. Showing videos already loaded.";
    } finally {
      feedLoading = false;
      if (canRender(container)) render(container, { resetScroll: !!userRefresh });
    }
  }

  function loadNextBatch(container) {
    if (feedLoading || uploadBusy) return;
    const filteredCount = poolForFilter().length;
    if (visibleCount >= filteredCount) return;
    visibleCount = Math.min(filteredCount, visibleCount + BATCH_SIZE);
    if (canRender(container)) render(container, { preserveScroll: true });
  }

  function setAdminStatus(container, text, className) {
    const status = container.querySelector("[data-watch-admin-status]");
    if (!status) return;
    status.textContent = text;
    status.className = `watch-admin-status${className ? ` ${className}` : ""}`;
  }

  function adminBatch(container) {
    const textarea = container.querySelector("[data-watch-urls]");
    return parseBulkText(textarea ? textarea.value : "");
  }

  function batchDescription(batch) {
    const parts = [`${batch.clips.length} supported link${batch.clips.length === 1 ? "" : "s"}`];
    if (batch.duplicateCount) parts.push(`${batch.duplicateCount} duplicate${batch.duplicateCount === 1 ? "" : "s"} removed`);
    if (batch.invalidCount) parts.push(`${batch.invalidCount} unsupported row${batch.invalidCount === 1 ? "" : "s"} will be skipped`);
    if (!batch.clips.length) parts.push("YouTube videos are collected automatically from RSS");
    return parts.join(" · ");
  }

  function bindAdminForm(container) {
    const textarea = container.querySelector("[data-watch-urls]");
    const fileInput = container.querySelector("[data-watch-file]");
    const check = container.querySelector("[data-watch-check]");
    const upload = container.querySelector("[data-watch-upload]");
    const rssSync = container.querySelector("[data-watch-rss-sync]");
    if (fileInput) fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file || !textarea) return;
      try {
        textarea.value = await file.text();
        const batch = adminBatch(container);
        setAdminStatus(container, batchDescription(batch), batch.clips.length ? "ok" : "warn");
      } catch (error) {
        setAdminStatus(container, "Could not read that file. Try a plain TXT or CSV file.", "error");
      }
    });
    if (textarea) textarea.addEventListener("input", () => {
      const batch = adminBatch(container);
      setAdminStatus(container, batchDescription(batch), batch.clips.length ? "ok" : "warn");
    });
    if (check) check.addEventListener("click", () => {
      const batch = adminBatch(container);
      setAdminStatus(container, batchDescription(batch), batch.clips.length ? "ok" : "warn");
    });
    if (upload) upload.addEventListener("click", () => uploadBatch(container));
    if (rssSync) rssSync.addEventListener("click", () => syncYoutubeNow(container));
  }

  async function uploadBatch(container) {
    if (uploadBusy || feedLoading) return;
    const batch = adminBatch(container);
    const tokenInput = container.querySelector("[data-watch-token]");
    const token = tokenInput ? tokenInput.value.trim() : "";
    if (!token) {
      setAdminStatus(container, "Enter the private WATCH_ADMIN_TOKEN set in Cloudflare before saving links.", "error");
      if (tokenInput) tokenInput.focus();
      return;
    }
    if (!batch.clips.length) {
      setAdminStatus(container, "No supported full video URLs found. YouTube is collected automatically; use full TikTok post URLs for manual clips.", "error");
      return;
    }
    if (batch.invalidCount && typeof window.confirm === "function") {
      const okay = window.confirm(`${batch.invalidCount} unsupported row(s) will be skipped. Save the ${batch.clips.length} valid, deduplicated links?`);
      if (!okay) return;
    }
    uploadBusy = true;
    const uploadButton = container.querySelector("[data-watch-upload]");
    if (uploadButton) { uploadButton.disabled = true; uploadButton.textContent = "Saving…"; }
    setAdminStatus(container, `Saving ${batch.clips.length} manual video links…`, "loading");
    try {
      const response = await fetch(apiUrl(IMPORT_PATH), {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ clips: batch.clips })
      });
      let result = {};
      try { result = await response.json(); } catch (error) {}
      if (!response.ok) {
        const message = response.status === 401
          ? "That admin token was not accepted. Check the Cloudflare WATCH_ADMIN_TOKEN secret."
          : result.error === "feed_storage_unconfigured"
            ? "Feed storage is not configured yet. Create/bind the Cloudflare KV namespace first."
            : `The manual links could not be saved (${response.status}). Check the Worker setup and try again.`;
        setAdminStatus(container, message, "error");
        return;
      }
      const saved = Number(result.count || batch.clips.length);
      if (tokenInput) tokenInput.value = "";
      try {
        applyFeedPayload(await fetchPool());
      } catch (error) {
        const merged = new Map(feedItems.map((clip) => [clip.id, clip]));
        batch.clips.slice(0, saved).forEach((clip) => merged.set(clip.id, clip));
        feedItems = shuffle(Array.from(merged.values()));
        feedMode = "daily";
        saveFeedCache();
      }
      feedNotice = "Your manual videos are saved. The YouTube feed is unchanged.";
      visibleCount = BATCH_SIZE;
      activeFilter = "all";
      render(container, { resetScroll: true });
      setAdminStatus(container, `${saved} manual links saved for 30 days.`, "ok");
    } catch (error) {
      setAdminStatus(container, "Could not reach the sync service. Check your connection and Worker deployment.", "error");
    } finally {
      uploadBusy = false;
      if (canRender(container)) {
        const button = container.querySelector("[data-watch-upload]");
        if (button) { button.disabled = false; button.textContent = "Save manual links"; }
      }
    }
  }

  async function syncYoutubeNow(container) {
    if (uploadBusy || feedLoading) return;
    const tokenInput = container.querySelector("[data-watch-token]");
    const token = tokenInput ? tokenInput.value.trim() : "";
    if (!token) {
      setAdminStatus(container, "Enter the private WATCH_ADMIN_TOKEN set in Cloudflare before syncing YouTube RSS.", "error");
      if (tokenInput) tokenInput.focus();
      return;
    }
    uploadBusy = true;
    const syncButton = container.querySelector("[data-watch-rss-sync]");
    if (syncButton) { syncButton.disabled = true; syncButton.textContent = "Checking feeds…"; }
    setAdminStatus(container, "Checking the 40 approved YouTube feeds and updating the rolling archive…", "loading");
    try {
      const response = await fetch(apiUrl(RSS_SYNC_PATH), {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` }
      });
      let result = {};
      try { result = await response.json(); } catch (error) {}
      if (!response.ok) {
        const message = response.status === 401
          ? "That admin token was not accepted. Check the Cloudflare WATCH_ADMIN_TOKEN secret."
          : result.error === "feed_storage_unconfigured"
            ? "Feed storage is not configured yet. Create/bind the Cloudflare KV namespace first."
            : `YouTube RSS sync failed (${response.status}). Check the Worker setup and try again.`;
        setAdminStatus(container, message, "error");
        return;
      }
      try { applyFeedPayload(await fetchPool()); }
      catch (error) {
        feedLastRssSyncAt = cleanText(result.lastSyncAt, 40);
        rssChannelStatus = {
          configured: Math.max(1, Number(result.channelCount) || 40),
          succeeded: Math.max(0, Number(result.successfulSources) || 0),
          failed: Math.max(0, Number(result.failedSources) || 0)
        };
      }
      const succeeded = Number(result.successfulSources || 0);
      const total = Number(result.channelCount || 40);
      const added = Number(result.addedCount || 0);
      feedNotice = `YouTube RSS checked ${succeeded}/${total} feeds; ${added} new video${added === 1 ? "" : "s"} added to the rolling pool.`;
      activeFilter = "all";
      visibleCount = BATCH_SIZE;
      if (tokenInput) tokenInput.value = "";
      render(container, { preserveScroll: true });
      setAdminStatus(container, `${succeeded}/${total} feeds checked · ${added} new videos added · rolling YouTube archive: ${Number(result.youtubeCount || feedSourceCounts.youtube)}.`, succeeded ? "ok" : "warn");
    } catch (error) {
      setAdminStatus(container, "Could not reach the YouTube RSS sync route. Check the Worker deployment and try again.", "error");
    } finally {
      uploadBusy = false;
      if (canRender(container)) {
        const button = container.querySelector("[data-watch-rss-sync]");
        if (button) { button.disabled = false; button.textContent = "Run YouTube RSS sync now"; }
      }
    }
  }

  window.SCHOLARHUB_WATCH = Object.freeze({
    get count() { return feedItems.length; },
    render
  });
})();
