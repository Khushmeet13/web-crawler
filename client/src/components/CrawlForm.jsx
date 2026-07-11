import { useState } from 'react';
import { startCrawl } from '../api.js';

const MODES = [
  { value: 'all', label: 'All modes' },
  { value: 'search', label: 'Search engine' },
  { value: 'llm', label: 'LLM text' },
  { value: 'data_mining', label: 'Data mining' },
];

export default function CrawlForm({ onJobStarted }) {
  const [seedsText, setSeedsText] = useState('');
  const [mode, setMode] = useState('all');
  const [maxPages, setMaxPages] = useState(100);
  const [maxDepth, setMaxDepth] = useState(3);
  const [concurrency, setConcurrency] = useState(10);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const seeds = seedsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    if (seeds.length === 0) {
      setError('Enter at least one seed URL to dispatch.');
      return;
    }

    setSubmitting(true);
    try {
      const { jobId } = await startCrawl({
        seeds,
        mode,
        maxPages: Number(maxPages),
        maxDepth: Number(maxDepth),
        concurrency: Number(concurrency),
      });
      onJobStarted(jobId, seeds, mode, Number(maxPages));
      setSeedsText('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="panel" style={styles.panel}>
      <div style={styles.header}>
        <span className="eyebrow">Dispatch</span>
        <h2 style={styles.title}>Send the crawler out</h2>
      </div>

      <form onSubmit={handleSubmit} style={styles.form}>
        <label className="field-label">
          Seed URLs — one per line
          <textarea
            className="control mono"
            value={seedsText}
            onChange={(e) => setSeedsText(e.target.value)}
            rows={4}
            placeholder="https://example.com&#10;https://another-site.com/blog"
            style={{ resize: 'vertical' }}
          />
        </label>

        <div style={styles.grid}>
          <label className="field-label">
            Mode
            <select className="control" value={mode} onChange={(e) => setMode(e.target.value)}>
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          <label className="field-label">
            Max pages
            <input
              className="control"
              type="number"
              min="1"
              value={maxPages}
              onChange={(e) => setMaxPages(e.target.value)}
            />
          </label>

          <label className="field-label">
            Max depth
            <input
              className="control"
              type="number"
              min="0"
              value={maxDepth}
              onChange={(e) => setMaxDepth(e.target.value)}
            />
          </label>

          <label className="field-label">
            Concurrency
            <input
              className="control"
              type="number"
              min="1"
              value={concurrency}
              onChange={(e) => setConcurrency(e.target.value)}
            />
          </label>
        </div>

        {error && <p style={styles.error}>{error}</p>}

        <div style={styles.footer}>
          <span style={styles.hint}>Respects robots.txt and per-host crawl-delay automatically.</span>
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Dispatching…' : 'Dispatch crawl'}
          </button>
        </div>
      </form>
    </div>
  );
}

const styles = {
  panel: { padding: 24 },
  header: { display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 20 },
  title: { margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: '-0.01em' },
  form: { display: 'flex', flexDirection: 'column', gap: 16 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12 },
  footer: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' },
  hint: { fontSize: 12, color: 'var(--text-faint)' },
  error: {
    color: 'var(--accent-coral)',
    fontSize: 13,
    margin: 0,
    background: 'rgba(239, 122, 104, 0.1)',
    border: '1px solid var(--accent-coral-dim)',
    borderRadius: 'var(--radius-sm)',
    padding: '8px 12px',
  },
};
