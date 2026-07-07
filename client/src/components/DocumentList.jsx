import { useEffect, useState } from 'react';
import { getDocuments } from '../api.js';
import JsonPreview from './JsonPreview.jsx';

const MODE_OPTIONS = [
  { value: '', label: 'All modes' },
  { value: 'search_engine', label: 'Search engine' },
  { value: 'llm_text', label: 'LLM text' },
  { value: 'data_mining', label: 'Data mining' },
];

export default function DocumentList({ refreshKey }) {
  const [mode, setMode] = useState('');
  const [documents, setDocuments] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');
      try {
        const data = await getDocuments({ mode: mode || undefined, limit: 20 });
        if (!cancelled) {
          setDocuments(data.documents);
          setTotal(data.total);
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
  }, [mode, refreshKey]);

  return (
    <div className="panel" style={styles.panel}>
      <div style={styles.header}>
        <div>
          <span className="eyebrow">Feed</span>
          <h2 style={styles.title}>
            Extracted documents <span style={styles.total}>{total}</span>
          </h2>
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

      <div style={styles.list}>
        {documents.map((doc) => {
          const isOpen = expandedId === doc._id;
          return (
            <div key={doc._id} className="rise-in" style={styles.item}>
              <button style={styles.itemHeader} onClick={() => setExpandedId(isOpen ? null : doc._id)}>
                <span style={styles.chevron}>{isOpen ? '▾' : '▸'}</span>
                <span className="mono" style={styles.badge}>
                  {doc.mode}
                </span>
                <span style={styles.itemTitle}>{doc.data.title || doc.url}</span>
              </button>
              {isOpen && (
                <div style={styles.itemBody}>
                  <JsonPreview data={doc.data} />
                </div>
              )}
            </div>
          );
        })}

        {!loading && documents.length === 0 && !error && (
          <p style={styles.emptyText}>No documents yet. Dispatch a crawl above to fill the feed.</p>
        )}
        {loading && <p style={styles.emptyText}>Loading…</p>}
      </div>
    </div>
  );
}

const styles = {
  panel: { padding: 24, display: 'flex', flexDirection: 'column', gap: 16 },
  header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' },
  title: { margin: '4px 0 0', fontSize: 18, fontWeight: 600 },
  total: { color: 'var(--text-faint)', fontWeight: 400, fontFamily: 'var(--font-mono)', fontSize: 14 },
  select: { width: 'auto', minWidth: 150 },
  errorText: { color: 'var(--accent-coral)', fontSize: 13, margin: 0 },
  list: { display: 'flex', flexDirection: 'column', gap: 6 },
  item: {
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-md)',
    overflow: 'hidden',
    background: 'var(--panel-raised)',
  },
  itemHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    width: '100%',
    background: 'transparent',
    border: 'none',
    padding: '10px 14px',
    textAlign: 'left',
    color: 'var(--text)',
  },
  chevron: { color: 'var(--text-faint)', fontSize: 11, width: 10 },
  badge: {
    fontSize: 10,
    padding: '2px 7px',
    borderRadius: 999,
    background: 'rgba(111, 179, 224, 0.12)',
    color: 'var(--accent-blue)',
    flexShrink: 0,
  },
  itemTitle: {
    fontSize: 13,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  itemBody: { padding: '0 14px 14px' },
  emptyText: { fontSize: 13, color: 'var(--text-faint)', textAlign: 'center', padding: '20px 0', margin: 0 },
};
