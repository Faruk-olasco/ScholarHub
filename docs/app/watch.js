/* Website-only curated video feed. Videos stay on their original platforms; this file stores links and display labels only. */
(function () {
  "use strict";

  const clips = [
    {
      id: "robot-phone-agents",
      platform: "YouTube",
      provider: "youtube",
      embedId: "e-cbY032V2A",
      url: "https://www.youtube.com/shorts/e-cbY032V2A",
      title: "This Robot Lets AI Agents Control Real Smartphones!",
      creator: "Techie Sapien",
      category: "ai",
      duration: "0:07",
      summary: "A quick demo of AI agents operating a real smartphone. The channel credits the original robot demo to @uncover.robotics."
    },
    {
      id: "nasa-exominer",
      platform: "YouTube",
      provider: "youtube",
      embedId: "pjhFe1sHMtg",
      url: "https://www.youtube.com/shorts/pjhFe1sHMtg",
      title: "NASA's Planet Hunting AI Tool",
      creator: "NASA's Ames Research Center",
      category: "science",
      duration: "1:25",
      summary: "NASA explains how ExoMiner++ uses machine learning to help identify exoplanets in mission data."
    },
    {
      id: "nasa-ai-technology",
      platform: "YouTube",
      provider: "youtube",
      embedId: "LRJiY3r4liQ",
      url: "https://www.youtube.com/shorts/LRJiY3r4liQ",
      title: "AI Use in NASA Technology",
      creator: "Learn With NASA",
      category: "ai",
      duration: "0:40",
      summary: "A short look at how NASA uses AI to inspect spacesuit gloves and support future lunar missions."
    },
    {
      id: "science-gifts",
      platform: "TikTok",
      provider: "tiktok",
      embedId: "7572281980381957407",
      url: "https://www.tiktok.com/@jadroppingscience/video/7572281980381957407",
      title: "4 Cool Gifts for Science Lovers!",
      creator: "JaDropping Science",
      category: "gadgets",
      duration: "1:37",
      summary: "Four playful science gadgets, including an Air Zooka, solar magnetic levitation, a spinning display and a wind tunnel."
    },
    {
      id: "indoor-tornado",
      platform: "TikTok",
      provider: "tiktok",
      embedId: "7493699097526897950",
      url: "https://www.tiktok.com/@kylekruegerr/video/7493699097526897950",
      title: "An Indoor Tornado Machine",
      creator: "Kyle Krueger",
      category: "gadgets",
      duration: "1:00",
      summary: "A compact vortex demonstration makes a visible tornado indoors."
    },
    {
      id: "nasa-lunar-landers",
      platform: "Instagram",
      provider: "instagram",
      embedId: "Dbn-XJhk0_-",
      url: "https://www.instagram.com/p/Dbn-XJhk0_-/",
      title: "Lunar Landers, Assemble",
      creator: "NASA (@nasa)",
      category: "science",
      summary: "A behind-the-scenes look inside clean rooms where commercial lunar landers are assembled for NASA missions."
    },
    {
      id: "nasa-asteroid-defense",
      platform: "Instagram",
      provider: "instagram",
      embedId: "Dd1gQBsCWE8",
      url: "https://www.instagram.com/p/Dd1gQBsCWE8/",
      title: "How Scientists Track a Potentially Hazardous Asteroid",
      creator: "NASA (@nasa)",
      category: "science",
      summary: "NASA's account of the global effort to track asteroid 2024 YR4, which was ultimately found to pose no threat to Earth."
    }
  ];

  const categoryNames = {
    ai: "AI & useful apps",
    gadgets: "Gadgets & inventions",
    science: "Tech & science"
  };
  const filterOptions = [
    { id: "all", label: "All clips" },
    { id: "ai", label: "AI & apps" },
    { id: "gadgets", label: "Gadgets & inventions" },
    { id: "science", label: "Tech & science" }
  ];
  let activeCategory = "all";
  let instagramEmbedPromise = null;

  function escapeHTML(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function playerUrl(clip) {
    if (clip.provider === "youtube") {
      const params = new URLSearchParams({ autoplay: "0", controls: "1", playsinline: "1", rel: "0" });
      if (location.protocol === "http:" || location.protocol === "https:") params.set("origin", location.origin);
      return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(clip.embedId)}?${params.toString()}`;
    }
    if (clip.provider === "tiktok") {
      const params = new URLSearchParams({
        autoplay: "0", controls: "1", music_info: "0", description: "0", rel: "0"
      });
      return `https://www.tiktok.com/player/v1/${encodeURIComponent(clip.embedId)}?${params.toString()}`;
    }
    return clip.url;
  }

  function playerMarkup(clip) {
    if (clip.provider === "instagram") {
      return `<div class="watch-player watch-player-instagram">
        <blockquote class="instagram-media" data-instgrm-permalink="${escapeHTML(clip.url)}" data-instgrm-version="14" style="background:#fff;border:0;border-radius:12px;box-shadow:none;margin:0 auto;max-width:540px;min-width:326px;padding:0;width:calc(100% - 2px)">
          <a class="watch-instagram-fallback" href="${escapeHTML(clip.url)}" target="_blank" rel="noopener noreferrer">View this Reel on Instagram</a>
        </blockquote>
      </div>`;
    }
    const frameTitle = `${clip.title} by ${clip.creator} on ${clip.platform}`;
    const allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    return `<div class="watch-player watch-player-${clip.provider}">
      <iframe src="${escapeHTML(playerUrl(clip))}" title="${escapeHTML(frameTitle)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="${allow}" allowfullscreen></iframe>
    </div>`;
  }

  function processInstagramEmbeds(container) {
    if (!container.querySelector(".instagram-media")) return;
    if (window.instgrm && window.instgrm.Embeds) {
      window.instgrm.Embeds.process();
      return;
    }
    if (!instagramEmbedPromise) {
      instagramEmbedPromise = new Promise((resolve) => {
        const script = document.createElement("script");
        script.async = true;
        script.setAttribute("data-cfasync", "false");
        script.src = "https://www.instagram.com/embed.js";
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.head.appendChild(script);
      });
    }
    instagramEmbedPromise.then(() => {
      if (window.instgrm && window.instgrm.Embeds) window.instgrm.Embeds.process();
    });
  }

  function clipMarkup(clip) {
    const duration = clip.duration ? `<span class="watch-duration">${escapeHTML(clip.duration)}</span>` : "";
    return `<article class="watch-card">
      <div class="watch-card-top">
        <span class="watch-category">${escapeHTML(categoryNames[clip.category])}</span>
        <span class="watch-platform">${escapeHTML(clip.platform)}${duration ? ` <span aria-hidden="true">·</span> ${duration}` : ""}</span>
      </div>
      ${playerMarkup(clip)}
      <div class="watch-card-body">
        <h2 class="watch-title">${escapeHTML(clip.title)}</h2>
        <p class="watch-summary">${escapeHTML(clip.summary)}</p>
        <div class="watch-attribution">By <strong>${escapeHTML(clip.creator)}</strong> · ${escapeHTML(clip.platform)}</div>
        <a class="watch-original" href="${escapeHTML(clip.url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Open original post on ${escapeHTML(clip.platform)} <span aria-hidden="true">↗</span></a>
      </div>
    </article>`;
  }

  function render(container) {
    if (!container) return;
    const visible = activeCategory === "all" ? clips : clips.filter((clip) => clip.category === activeCategory);
    const filterMarkup = filterOptions.map((option) => {
      const count = option.id === "all" ? clips.length : clips.filter((clip) => clip.category === option.id).length;
      const selected = option.id === activeCategory;
      return `<button type="button" class="watch-filter${selected ? " on" : ""}" data-watch-filter="${escapeHTML(option.id)}" aria-pressed="${selected}">${escapeHTML(option.label)} <span>${count}</span></button>`;
    }).join("");

    container.classList.add("watch-feed");
    container.innerHTML = `
      <section class="watch-hero" aria-labelledby="watchHeading">
        <div class="watch-kicker">ScholarHub · Watch</div>
        <h1 id="watchHeading">Small clips. Big ideas.</h1>
        <p>Quick AI and app demos, clever inventions, and tech and science explainers—curated from creators and science and technology channels.</p>
        <div class="watch-hero-meta">${visible.length} ${visible.length === 1 ? "clip" : "clips"} · YouTube, TikTok &amp; Instagram</div>
      </section>
      <div class="watch-filters" role="group" aria-label="Filter Watch clips">${filterMarkup}</div>
      ${visible.map(clipMarkup).join("")}
      <p class="watch-note">Players load and stream directly from YouTube, TikTok or Instagram; autoplay is not requested. Those providers may receive basic request data when an embed loads, and playback uses your data. ScholarHub keeps only the curated links and display labels, not video files. If a player is unavailable, open the original post from its card.</p>`;

    if (visible.some((clip) => clip.provider === "instagram")) processInstagramEmbeds(container);
    container.querySelectorAll("[data-watch-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        activeCategory = button.dataset.watchFilter;
        render(container);
      });
    });
  }

  window.SCHOLARHUB_WATCH = Object.freeze({ count: clips.length, render });
})();
