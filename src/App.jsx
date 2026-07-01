import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Gauge,
  Globe2,
  Image,
  Link2Off,
  LockKeyhole,
  Search,
  ShieldCheck,
  Smartphone,
  Wrench
} from "lucide-react";

const sampleUrls = [
  "https://example.com",
  "https://wordpress.org",
  "https://developer.mozilla.org"
];

const categoryMeta = {
  performance: { label: "Performance", icon: Gauge },
  mobile: { label: "Mobile Readiness", icon: Smartphone },
  links: { label: "Broken Links", icon: Link2Off },
  images: { label: "Image Optimization", icon: Image },
  seo: { label: "SEO Basics", icon: Search },
  accessibility: { label: "Accessibility", icon: ShieldCheck },
  security: { label: "Security / SSL", icon: LockKeyhole },
  wordpress: { label: "WordPress Maintenance", icon: Wrench }
};

function App() {
  const [url, setUrl] = useState("");
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function runAudit(nextUrl = url) {
    setLoading(true);
    setError("");
    setAudit(null);

    try {
      const response = await fetch(`/api/audit?url=${encodeURIComponent(nextUrl)}`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Audit failed.");
      }

      setAudit(data);
    } catch (auditError) {
      setError(auditError.message);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    runAudit();
  }

  return (
    <main className="app-shell">
      <section className="audit-hero">
        <div className="app-container">
          <div className="hero-layout">
            <div className="hero-copy">
              <div className="brand-mark mb-4">
                <Globe2 size={22} />
                <span>SiteCare Audit Dashboard</span>
              </div>
              <h1>Turn website maintenance signals into prioritized client fixes.</h1>
              <p className="lead">
                Enter a public URL to inspect live page markup, headers, links, images, SEO tags,
                accessibility basics, security signals, and visible WordPress maintenance clues.
              </p>
            </div>
            <div className="hero-form-wrap">
              <form className="audit-form" onSubmit={handleSubmit}>
                <label htmlFor="websiteUrl" className="form-label">Website URL</label>
                <div className="input-group">
                  <input
                    id="websiteUrl"
                    className="form-control"
                    type="text"
                    inputMode="url"
                    placeholder="https://example.com"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                  />
                  <button className="btn btn-primary" disabled={loading || !url.trim()}>
                    {loading ? "Auditing..." : "Run Audit"}
                  </button>
                </div>
                <div className="sample-row" aria-label="Sample audit URLs">
                  {sampleUrls.map((sample) => (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary"
                      key={sample}
                      onClick={() => {
                        setUrl(sample);
                        runAudit(sample);
                      }}
                    >
                      {new URL(sample).host}
                    </button>
                  ))}
                </div>
              </form>
            </div>
          </div>
        </div>
      </section>

      <section className="app-container dashboard-space">
        {error && (
          <div className="alert alert-danger d-flex align-items-center gap-2" role="alert">
            <AlertTriangle size={20} />
            <span>{error}</span>
          </div>
        )}

        {!audit && !loading && !error && <EmptyState />}
        {loading && <LoadingState />}
        {audit && <AuditDashboard audit={audit} />}
      </section>
    </main>
  );
}

function EmptyState() {
  return (
    <div className="empty-state">
      <Gauge size={36} />
      <h2>Ready to inspect a site</h2>
      <p>Run an audit to generate a technical support dashboard and downloadable summary.</p>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="loading-state">
      <div className="spinner-border text-primary" role="status" />
      <p>Fetching the page, checking links, and reviewing maintenance signals...</p>
    </div>
  );
}

function AuditDashboard({ audit }) {
  return (
    <div className="audit-dashboard">
      <div className="dashboard-header">
        <div>
          <p className="eyebrow">Live audit result</p>
          <h2>{audit.page.title}</h2>
          <a href={audit.finalUrl} target="_blank" rel="noreferrer" className="external-link">
            {audit.finalUrl}
            <ExternalLink size={16} />
          </a>
        </div>
        <DownloadReportButton audit={audit} />
      </div>

      <div className="row g-3 g-xl-4 mb-4">
        <div className="col-md-4">
          <OverallScore score={audit.overallScore} />
        </div>
        <div className="col-md-8">
          <PageSnapshot audit={audit} />
        </div>
      </div>

      <div className="row g-3 g-xl-4 mb-4">
        {Object.entries(audit.categories).map(([key, category]) => (
          <div className="col-md-6 col-xl-3" key={key}>
            <CategoryCard meta={categoryMeta[key]} category={category} />
          </div>
        ))}
      </div>

      <div className="row g-4 align-items-start">
        <div className="col-xl-8">
          <PriorityFixes recommendations={audit.recommendations} />
        </div>
        <div className="col-xl-4">
          <EvidencePanel audit={audit} />
        </div>
      </div>
    </div>
  );
}

function OverallScore({ score }) {
  return (
    <div className="score-panel">
      <div className="score-ring" style={{ "--score": `${score}%` }}>
        <span>{score}</span>
      </div>
      <div>
        <h3>Overall Health</h3>
        <p>{score >= 85 ? "Strong maintenance baseline." : score >= 70 ? "Usable, with visible fixes." : "Needs focused support work."}</p>
      </div>
    </div>
  );
}

function PageSnapshot({ audit }) {
  const snapshot = [
    ["HTTP Status", audit.page.status],
    ["Initial Response", `${audit.page.loadMs}ms`],
    ["HTML Size", `${audit.page.htmlKb}KB`],
    ["Links Found", audit.categories.links.totalFound],
    ["Images Found", audit.categories.images.totals.images],
    ["Audited", new Date(audit.auditedAt).toLocaleString()]
  ];

  return (
    <div className="snapshot-grid">
      {snapshot.map(([label, value]) => (
        <div className="snapshot-item" key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}

function CategoryCard({ meta, category }) {
  const Icon = meta.icon;
  const checks = category.checks || [];

  return (
    <article className="category-card">
      <div className="category-topline">
        <div className="category-icon">
          <Icon size={19} />
        </div>
        <ScoreBadge score={category.score} />
      </div>
      <h3>{meta.label}</h3>
      <p>{category.summary}</p>
      {checks.length > 0 && (
        <ul className="check-list">
          {checks.slice(0, 3).map((item) => (
            <li key={item.label}>
              {item.passed ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
              <span>{item.label}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function ScoreBadge({ score }) {
  const className = score >= 85 ? "good" : score >= 70 ? "warn" : "bad";
  return <span className={`score-badge ${className}`}>{score}</span>;
}

function PriorityFixes({ recommendations }) {
  return (
    <section className="work-panel">
      <div className="panel-heading">
        <h3>Recommended Fixes</h3>
        <span>{recommendations.length} items</span>
      </div>
      {recommendations.length === 0 ? (
        <p className="muted-copy">No priority fixes were detected from the checks this dashboard can run.</p>
      ) : (
        <div className="fix-list">
          {recommendations.map((recommendation, index) => (
            <div className="fix-item" key={`${recommendation.area}-${recommendation.issue}`}>
              <div className={`priority-dot ${recommendation.priority.toLowerCase()}`}>{index + 1}</div>
              <div>
                <div className="fix-title">
                  <span className={`priority-label ${recommendation.priority.toLowerCase()}`}>{recommendation.priority}</span>
                  <strong>{recommendation.area}</strong>
                </div>
                <p>{recommendation.issue}</p>
                <small>{recommendation.fix}</small>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function EvidencePanel({ audit }) {
  const broken = audit.categories.links.broken.slice(0, 5);
  const wordpress = audit.categories.wordpress;
  const imageSamples = audit.categories.images.samples.slice(0, 4);

  return (
    <section className="work-panel">
      <div className="panel-heading">
        <h3>Audit Evidence</h3>
      </div>
      <div className="evidence-block">
        <h4>Broken Link Samples</h4>
        {broken.length ? broken.map((link) => (
          <p key={link.url}>{link.status}: {link.url}</p>
        )) : <p>No broken links in the checked sample.</p>}
      </div>
      <div className="evidence-block">
        <h4>WordPress Signals</h4>
        <p>{wordpress.detected ? "Detected from public page signals." : "No obvious WordPress signals found."}</p>
        {wordpress.plugins.length > 0 && <p>Plugins: {wordpress.plugins.join(", ")}</p>}
        {wordpress.themes.length > 0 && <p>Themes: {wordpress.themes.join(", ")}</p>}
      </div>
      <div className="evidence-block">
        <h4>Image Samples</h4>
        {imageSamples.length ? imageSamples.map((image) => (
          <p key={image.src || image.alt}>{image.hasAlt ? "Alt ok" : "Missing alt"}: {shorten(image.src || "Inline image")}</p>
        )) : <p>No images found on the audited page.</p>}
      </div>
    </section>
  );
}

function DownloadReportButton({ audit }) {
  const reportText = useMemo(() => buildReportText(audit), [audit]);

  function downloadReport() {
    const blob = new Blob([reportText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `sitecare-audit-${audit.page.finalHost || "website"}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <button className="btn btn-outline-primary btn-download" onClick={downloadReport}>
      <Download size={17} />
      Download Summary
    </button>
  );
}

function buildReportText(audit) {
  const fixes = audit.recommendations.length
    ? audit.recommendations.map((item, index) => `${index + 1}. [${item.priority}] ${item.area}: ${item.issue}\n   Fix: ${item.fix}`).join("\n")
    : "No priority recommendations detected.";

  return `SiteCare Audit Summary

Website: ${audit.finalUrl}
Audited: ${new Date(audit.auditedAt).toLocaleString()}
Overall Health Score: ${audit.overallScore}/100

Scores
- Performance: ${audit.categories.performance.score}/100
- Mobile Readiness: ${audit.categories.mobile.score}/100
- Links: ${audit.categories.links.score}/100
- Images: ${audit.categories.images.score}/100
- SEO: ${audit.categories.seo.score}/100
- Accessibility: ${audit.categories.accessibility.score}/100
- Security: ${audit.categories.security.score}/100
- WordPress Maintenance: ${audit.categories.wordpress.score}/100

Recommended Fixes
${fixes}

Notes
This report is generated from public page markup, response headers, and sampled link checks. Private CMS/plugin status still needs admin access to confirm.`;
}

function shorten(value) {
  return value.length > 74 ? `${value.slice(0, 74)}...` : value;
}

export default App;
