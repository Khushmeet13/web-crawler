import { useEffect, useState } from 'react';
import { getDocuments } from '../api.js';
import JsonPreview from './JsonPreview.jsx';

const MODE_OPTIONS = [
  { value: '', label: 'All modes' },
  { value: 'search_engine', label: 'Search engine' },
  { value: 'llm_text', label: 'LLM text' },
  { value: 'data_mining', label: 'Data mining' },
];

const PAGE_SIZE = 20;

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export default function DocumentList({ refreshKey, hostFilter, onDocumentsLoaded }) {
  const [mode, setMode] = useState('');
  const [documents, setDocuments] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');
      try {
        const data = await getDocuments({ mode: mode || undefined, limit: PAGE_SIZE, skip: 0 });
        if (!cancelled) {
          setDocuments(data.documents);
          setTotal(data.total);
          onDocumentsLoaded?.(data.documents);
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, refreshKey]);

  async function loadMore() {
    setLoadingMore(true);
    setError('');
    try {
      const data = await getDocuments({ mode: mode || undefined, limit: PAGE_SIZE, skip: documents.length });
      const merged = [...documents, ...data.documents];
      setDocuments(merged);
      setTotal(data.total);
      onDocumentsLoaded?.(merged);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingMore(false);
    }
  }

  const visibleDocs = hostFilter ? documents.filter((d) => hostOf(d.url) === hostFilter) : documents;
  const remaining = total - documents.length;

  return (
    <div className="panel" style={styles.panel}>
      <div style={styles.header}>
        <div>
          <span className="eyebrow">Feed</span>
          <h2 style={styles.title}>
            Extracted documents <span style={styles.total}>{total}</span>
          </h2>
          {hostFilter && (
            <p style={styles.filterNote}>
              filtered to <span className="mono">{hostFilter}</span> ({visibleDocs.length} shown from loaded page)
            </p>
          )}
        </div>
        <select className="control" style={styles.select} value={mode} onChange={(e) => setMode(e.target.value)}>
          {MODE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {error && <p style={styles.errorText}>{error}</p>}

      <div style={styles.grid}>
        {visibleDocs.map((doc) => {
          const isOpen = expandedId === doc._id;
          return (
            <div key={doc._id} className="rise-in doc-card" style={{ ...styles.card, ...(isOpen ? styles.cardOpen : {}) }}>
              <button style={styles.cardHeader} onClick={() => setExpandedId(isOpen ? null : doc._id)}>
                <span className="mono" style={styles.badge}>
                  {doc.mode}
                </span>
                <span style={styles.chevron}>{isOpen ? '▾' : '▸'}</span>
              </button>
              <p style={styles.cardTitle}>{doc.data.title || doc.url}</p>
              <p style={styles.cardHost} className="mono">
                {hostOf(doc.url)}
              </p>
              {isOpen && (
                <div style={styles.cardBody}>
                  <JsonPreview data={doc.data} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!loading && visibleDocs.length === 0 && !error && (
        <p style={styles.emptyText}>
          {hostFilter ? 'No loaded documents match this host yet.' : 'No documents yet. Dispatch a crawl above to fill the feed.'}
        </p>
      )}
      {loading && <p style={styles.emptyText}>Loading…</p>}

      {!loading && !hostFilter && remaining > 0 && (
        <button className="load-more-btn" style={styles.loadMoreBtn} onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : `Load ${Math.min(PAGE_SIZE, remaining)} more (${remaining} remaining)`}
        </button>
      )}
    </div>
  );
}

const styles = {
  panel: { padding: 24, display: 'flex', flexDirection: 'column', gap: 16 },
  header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' },
  title: { margin: '4px 0 0', fontSize: 18, fontWeight: 600 },
  total: { color: 'var(--text-faint)', fontWeight: 400, fontFamily: 'var(--font-mono)', fontSize: 14 },
  filterNote: { fontSize: 11.5, color: 'var(--accent-blue)', margin: '4px 0 0' },
  select: { width: 'auto', minWidth: 150 },
  errorText: { color: 'var(--accent-coral)', fontSize: 13, margin: 0 },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
    gap: 10,
    alignItems: 'start',
  },
  card: {
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-md)',
    background: 'var(--panel-raised)',
    padding: '12px 14px',
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  cardOpen: { gridColumn: 'span 2', borderColor: 'var(--border-strong)' },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    background: 'transparent',
    border: 'none',
    padding: 0,
    width: '100%',
  },
  badge: {
    fontSize: 10,
    padding: '2px 7px',
    borderRadius: 999,
    background: 'rgba(111, 179, 224, 0.12)',
    color: 'var(--accent-blue)',
    flexShrink: 0,
  },
  chevron: { color: 'var(--text-faint)', fontSize: 11 },
  cardTitle: {
    fontSize: 13,
    color: 'var(--text)',
    margin: 0,
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
  },
  cardHost: { fontSize: 10.5, color: 'var(--text-faint)', margin: 0 },
  cardBody: { marginTop: 4 },
  emptyText: { fontSize: 13, color: 'var(--text-faint)', textAlign: 'center', padding: '20px 0', margin: 0 },
  loadMoreBtn: {
    marginTop: 4,
    padding: '10px 16px',
    fontSize: 12.5,
    fontFamily: 'var(--font-mono)',
    color: 'var(--text-dim)',
    background: 'var(--panel-raised)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    alignSelf: 'center',
  },
};