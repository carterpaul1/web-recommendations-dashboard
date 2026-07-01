import express from "express";
import cors from "cors";
import * as cheerio from "cheerio";
import { performance } from "node:perf_hooks";

const app = express();
const PORT = process.env.PORT || 4174;
const MAX_LINK_CHECKS = 18;
const REQUEST_TIMEOUT_MS = 10000;

app.use(cors());
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/audit", async (req, res) => {
  try {
    const targetUrl = normalizeUrl(req.query.url);
    const audit = await auditWebsite(targetUrl);
    res.json(audit);
  } catch (error) {
    res.status(400).json({
      message: error.message || "Unable to audit that website."
    });
  }
});

function normalizeUrl(value) {
  if (!value || typeof value !== "string") {
    throw new Error("Enter a website URL to audit.");
  }

  const trimmed = value.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withProtocol);

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Only HTTP and HTTPS websites can be audited.");
  }

  return parsed.toString();
}

async function auditWebsite(targetUrl) {
  const startedAt = performance.now();
  const response = await fetchWithTimeout(targetUrl);
  const completedAt = performance.now();
  const html = await response.text();
  const finalUrl = response.url || targetUrl;
  const $ = cheerio.load(html);

  const page = collectPageBasics($, finalUrl, response, completedAt - startedAt, html);
  const seo = collectSeo($, finalUrl);
  const mobile = collectMobileReadiness($);
  const images = collectImages($, finalUrl);
  const accessibility = collectAccessibility($);
  const security = collectSecurity(finalUrl, response.headers);
  const wordpress = await collectWordPress($, finalUrl);
  const links = await collectLinks($, finalUrl);
  const performanceAudit = collectPerformance(page, images, links);
  const categories = {
    performance: performanceAudit,
    mobile,
    links,
    images,
    seo,
    accessibility,
    security,
    wordpress
  };
  const recommendations = buildRecommendations(categories);
  const overallScore = scoreAverage([
    performanceAudit.score,
    mobile.score,
    links.score,
    images.score,
    seo.score,
    accessibility.score,
    security.score,
    wordpress.score
  ]);

  return {
    url: targetUrl,
    finalUrl,
    auditedAt: new Date().toISOString(),
    overallScore,
    page,
    categories,
    recommendations
  };
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      redirect: "follow",
      headers: {
        "user-agent": "SiteCareAuditDashboard/0.1 (+portfolio web maintenance audit)"
      },
      signal: controller.signal,
      ...options
    });

    if (!response.ok) {
      throw new Error(`Website returned HTTP ${response.status}.`);
    }

    return response;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("The website took too long to respond.");
    }

    throw new Error(error.message || "Could not fetch the website.");
  } finally {
    clearTimeout(timer);
  }
}

function collectPageBasics($, finalUrl, response, loadMs, html) {
  return {
    title: $("title").first().text().trim() || "Untitled page",
    status: response.status,
    contentType: response.headers.get("content-type") || "Unknown",
    loadMs: Math.round(loadMs),
    htmlKb: Math.round(Buffer.byteLength(html, "utf8") / 1024),
    totalLinks: $("a[href]").length,
    totalImages: $("img").length,
    finalHost: new URL(finalUrl).host
  };
}

function collectSeo($, finalUrl) {
  const title = $("title").first().text().trim();
  const description = $('meta[name="description"]').attr("content")?.trim() || "";
  const h1s = $("h1").map((_, el) => $(el).text().trim()).get().filter(Boolean);
  const canonical = $('link[rel="canonical"]').attr("href") || "";
  const robots = $('meta[name="robots"]').attr("content") || "";
  const ogTitle = $('meta[property="og:title"]').attr("content") || "";
  const issues = [];

  if (!title) issues.push("Missing page title.");
  if (title.length > 65) issues.push("Page title is longer than the common search result range.");
  if (!description) issues.push("Missing meta description.");
  if (description.length > 160) issues.push("Meta description is longer than the common search result range.");
  if (h1s.length === 0) issues.push("Missing H1 heading.");
  if (h1s.length > 1) issues.push("Multiple H1 headings found.");
  if (!canonical) issues.push("Missing canonical URL.");
  if (!ogTitle) issues.push("Missing Open Graph title.");

  return {
    score: clampScore(100 - issues.length * 12),
    summary: issues.length ? `${issues.length} SEO basics need attention.` : "Core SEO tags look healthy.",
    checks: [
      check("Page title", Boolean(title), title || "Not found"),
      check("Meta description", Boolean(description), description || "Not found"),
      check("Single H1", h1s.length === 1, h1s.length ? `${h1s.length} found` : "None found"),
      check("Canonical URL", Boolean(canonical), canonical || "Not found"),
      check("Robots meta", true, robots || "No restrictive robots tag found"),
      check("Open Graph title", Boolean(ogTitle), ogTitle || "Not found")
    ],
    details: {
      title,
      description,
      canonical: canonical ? new URL(canonical, finalUrl).toString() : "",
      h1s
    },
    issues
  };
}

function collectMobileReadiness($) {
  const viewport = $('meta[name="viewport"]').attr("content") || "";
  const hasResponsiveViewport = /width\s*=\s*device-width/i.test(viewport);
  const fixedWidthHints = $('[width]').length + $('[style*="width:"]').length;
  const issues = [];

  if (!hasResponsiveViewport) issues.push("Viewport meta tag is missing or not using device width.");
  if (fixedWidthHints > 20) issues.push("Many fixed-width attributes or inline styles were detected.");

  return {
    score: clampScore(100 - issues.length * 22 - Math.min(fixedWidthHints, 30)),
    summary: issues.length ? "Mobile readiness needs review." : "Responsive basics are present.",
    checks: [
      check("Viewport tag", hasResponsiveViewport, viewport || "Not found"),
      check("Fixed-width signals", fixedWidthHints <= 20, `${fixedWidthHints} detected`)
    ],
    issues
  };
}

function collectImages($, finalUrl) {
  const images = $("img").map((_, el) => {
    const src = $(el).attr("src") || $(el).attr("data-src") || "";
    const alt = $(el).attr("alt");
    const width = $(el).attr("width");
    const height = $(el).attr("height");
    const absoluteUrl = src ? new URL(src, finalUrl).toString() : "";
    const extension = absoluteUrl.split("?")[0].split(".").pop()?.toLowerCase() || "";

    return {
      src: absoluteUrl,
      alt: alt ?? "",
      hasAlt: typeof alt === "string" && alt.trim().length > 0,
      hasDimensions: Boolean(width && height),
      modernFormat: ["webp", "avif", "svg"].includes(extension)
    };
  }).get();

  const missingAlt = images.filter((image) => !image.hasAlt).length;
  const missingDimensions = images.filter((image) => !image.hasDimensions).length;
  const nonModern = images.filter((image) => image.src && !image.modernFormat).length;
  const issues = [];

  if (missingAlt) issues.push(`${missingAlt} images are missing useful alt text.`);
  if (missingDimensions) issues.push(`${missingDimensions} images are missing width and height attributes.`);
  if (nonModern) issues.push(`${nonModern} images may benefit from WebP or AVIF formats.`);

  return {
    score: clampScore(100 - missingAlt * 4 - missingDimensions * 3 - nonModern * 2),
    summary: issues.length ? "Image optimization opportunities found." : "Image markup looks tidy.",
    totals: {
      images: images.length,
      missingAlt,
      missingDimensions,
      nonModern
    },
    samples: images.slice(0, 8),
    issues
  };
}

function collectAccessibility($) {
  const imagesWithoutAlt = $("img").filter((_, el) => !($(el).attr("alt") || "").trim()).length;
  const inputsWithoutLabels = $("input, select, textarea").filter((_, el) => {
    const id = $(el).attr("id");
    const aria = $(el).attr("aria-label") || $(el).attr("aria-labelledby");
    const wrapped = $(el).parents("label").length > 0;
    const explicit = id ? $(`label[for="${id}"]`).length > 0 : false;
    return !aria && !wrapped && !explicit && $(el).attr("type") !== "hidden";
  }).length;
  const emptyButtons = $("button, a").filter((_, el) => !$(el).text().trim() && !$(el).attr("aria-label")).length;
  const h1Count = $("h1").length;
  const issues = [];

  if (imagesWithoutAlt) issues.push(`${imagesWithoutAlt} images need alt text review.`);
  if (inputsWithoutLabels) issues.push(`${inputsWithoutLabels} form controls appear to be unlabeled.`);
  if (emptyButtons) issues.push(`${emptyButtons} buttons or links need accessible names.`);
  if (h1Count !== 1) issues.push("Heading structure should include one clear H1.");

  return {
    score: clampScore(100 - imagesWithoutAlt * 5 - inputsWithoutLabels * 12 - emptyButtons * 10 - (h1Count === 1 ? 0 : 10)),
    summary: issues.length ? "Accessibility basics need attention." : "Accessibility basics look solid.",
    checks: [
      check("Image alt text", imagesWithoutAlt === 0, `${imagesWithoutAlt} missing`),
      check("Form labels", inputsWithoutLabels === 0, `${inputsWithoutLabels} unlabeled`),
      check("Accessible link/button names", emptyButtons === 0, `${emptyButtons} missing names`),
      check("Main H1 structure", h1Count === 1, `${h1Count} H1 headings`)
    ],
    issues
  };
}

function collectSecurity(finalUrl, headers) {
  const isHttps = new URL(finalUrl).protocol === "https:";
  const headerChecks = [
    ["Strict Transport Security", "strict-transport-security"],
    ["Content Security Policy", "content-security-policy"],
    ["X-Frame-Options", "x-frame-options"],
    ["X-Content-Type-Options", "x-content-type-options"],
    ["Referrer Policy", "referrer-policy"]
  ];
  const checks = [
    check("HTTPS", isHttps, isHttps ? "Secure protocol" : "HTTP detected"),
    ...headerChecks.map(([label, header]) => check(label, Boolean(headers.get(header)), headers.get(header) || "Not found"))
  ];
  const missing = checks.filter((item) => !item.passed).map((item) => item.label);

  return {
    score: clampScore(100 - missing.length * 12),
    summary: missing.length ? "Security headers need review." : "HTTPS and common security headers are present.",
    checks,
    issues: missing.map((label) => `${label} is missing or not detected.`)
  };
}

async function collectWordPress($, finalUrl) {
  const htmlSignals = [];
  const assetUrls = [];

  $("[src], [href]").each((_, el) => {
    const value = $(el).attr("src") || $(el).attr("href");
    if (value) assetUrls.push(value);
  });

  if (assetUrls.some((url) => url.includes("/wp-content/"))) htmlSignals.push("wp-content asset paths");
  if (assetUrls.some((url) => url.includes("/wp-includes/"))) htmlSignals.push("wp-includes asset paths");

  const generator = $('meta[name="generator"]').attr("content") || "";
  if (/wordpress/i.test(generator)) htmlSignals.push(`generator meta: ${generator}`);

  let wpJsonDetected = false;
  try {
    const wpJson = await fetchWithTimeout(new URL("/wp-json/", finalUrl).toString(), { method: "GET" });
    wpJsonDetected = wpJson.ok;
  } catch {
    wpJsonDetected = false;
  }

  const pluginMatches = new Set();
  const themeMatches = new Set();
  assetUrls.forEach((url) => {
    const plugin = url.match(/\/wp-content\/plugins\/([^/]+)/i)?.[1];
    const theme = url.match(/\/wp-content\/themes\/([^/]+)/i)?.[1];
    if (plugin) pluginMatches.add(plugin);
    if (theme) themeMatches.add(theme);
  });

  const detected = htmlSignals.length > 0 || wpJsonDetected;
  const issues = [];
  if (detected && pluginMatches.size > 0) issues.push("Public plugin asset paths were detected; confirm plugins are current.");
  if (detected && themeMatches.size > 0) issues.push("Public theme asset paths were detected; confirm theme maintenance status.");
  if (detected && generator) issues.push("WordPress version information may be exposed in generator metadata.");

  return {
    score: detected ? clampScore(88 - issues.length * 8) : 100,
    detected,
    summary: detected ? "WordPress signals were detected." : "No obvious WordPress signals detected.",
    checks: [
      check("WordPress detected", detected, detected ? "Public WordPress signals found" : "No clear public signals"),
      check("REST API", wpJsonDetected, wpJsonDetected ? "/wp-json is available" : "/wp-json not detected"),
      check("Plugin paths", pluginMatches.size === 0, `${pluginMatches.size} public plugin paths`),
      check("Theme paths", themeMatches.size === 0, `${themeMatches.size} public theme paths`)
    ],
    plugins: Array.from(pluginMatches).slice(0, 8),
    themes: Array.from(themeMatches).slice(0, 4),
    signals: htmlSignals,
    issues
  };
}

async function collectLinks($, finalUrl) {
  const baseHost = new URL(finalUrl).host;
  const rawLinks = $("a[href]").map((_, el) => $(el).attr("href")).get();
  const normalized = Array.from(new Set(rawLinks
    .filter((href) => href && !href.startsWith("#") && !href.startsWith("mailto:") && !href.startsWith("tel:") && !href.startsWith("javascript:"))
    .map((href) => new URL(href, finalUrl).toString())));

  const linksToCheck = normalized.slice(0, MAX_LINK_CHECKS);
  const checked = await Promise.all(linksToCheck.map(async (url) => {
    try {
      const response = await fetch(url, {
        method: "HEAD",
        redirect: "follow",
        signal: AbortSignal.timeout(6000),
        headers: {
          "user-agent": "SiteCareAuditDashboard/0.1"
        }
      });
      return {
        url,
        status: response.status,
        ok: response.ok,
        type: new URL(url).host === baseHost ? "internal" : "external"
      };
    } catch {
      return {
        url,
        status: "error",
        ok: false,
        type: new URL(url).host === baseHost ? "internal" : "external"
      };
    }
  }));

  const broken = checked.filter((link) => !link.ok);

  return {
    score: clampScore(100 - broken.length * 10),
    summary: broken.length ? `${broken.length} checked links need review.` : "Checked links responded successfully.",
    totalFound: normalized.length,
    checkedCount: checked.length,
    brokenCount: broken.length,
    checked,
    broken,
    issues: broken.map((link) => `${link.url} returned ${link.status}.`)
  };
}

function collectPerformance(page, images, links) {
  const penalties = [
    Math.max(0, page.loadMs - 1200) / 90,
    Math.max(0, page.htmlKb - 180) / 8,
    Math.max(0, images.totals.images - 12) * 2,
    Math.max(0, links.totalFound - 80) / 6
  ];
  const penalty = penalties.reduce((sum, value) => sum + value, 0);
  const issues = [];

  if (page.loadMs > 1200) issues.push(`Initial HTML response took ${page.loadMs}ms.`);
  if (page.htmlKb > 180) issues.push(`HTML document is ${page.htmlKb}KB before assets.`);
  if (images.totals.images > 12) issues.push(`${images.totals.images} images were found on the page.`);
  if (links.totalFound > 80) issues.push(`${links.totalFound} links were found; crawl complexity may be high.`);

  return {
    score: clampScore(100 - penalty),
    summary: issues.length ? "Performance signals need review." : "Initial response and page weight signals look healthy.",
    metrics: {
      responseMs: page.loadMs,
      htmlKb: page.htmlKb,
      imageCount: images.totals.images,
      linkCount: links.totalFound
    },
    issues
  };
}

function buildRecommendations(categories) {
  const sources = [
    ["Critical", "Security", categories.security.issues],
    ["High", "Broken links", categories.links.issues],
    ["High", "Accessibility", categories.accessibility.issues],
    ["Medium", "Mobile", categories.mobile.issues],
    ["Medium", "SEO", categories.seo.issues],
    ["Medium", "Images", categories.images.issues],
    ["Low", "Performance", categories.performance.issues],
    ["Low", "WordPress maintenance", categories.wordpress.issues]
  ];

  return sources.flatMap(([priority, area, issues]) => issues.map((issue) => ({
    priority,
    area,
    issue,
    fix: fixFor(area, issue)
  }))).slice(0, 14);
}

function fixFor(area, issue) {
  const fixes = {
    Security: "Enable HTTPS and add missing security headers at the server or hosting layer.",
    "Broken links": "Update the URL, redirect the old path, or remove the stale link from the page.",
    Accessibility: "Add descriptive labels, alt text, and accessible names so assistive technology can interpret the page.",
    Mobile: "Review the responsive viewport and replace fixed-width layout patterns with fluid Bootstrap/grid sizing.",
    SEO: "Update metadata and heading structure so search engines and shared previews understand the page.",
    Images: "Add missing alt/dimensions and convert large raster images to compressed WebP or AVIF where appropriate.",
    Performance: "Reduce initial page weight, compress assets, and lazy-load non-critical images.",
    "WordPress maintenance": "Confirm visible themes/plugins are updated, supported, backed up, and not exposing unnecessary version details."
  };

  return fixes[area] || `Review this ${area.toLowerCase()} item and document the fix.`;
}

function check(label, passed, detail) {
  return {
    label,
    passed,
    detail
  };
}

function scoreAverage(scores) {
  return Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

function clampScore(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

app.listen(PORT, () => {
  console.log(`SiteCare audit API running at http://127.0.0.1:${PORT}`);
});
