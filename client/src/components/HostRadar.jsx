import { useMemo } from 'react';

const SIZE = 360;
const CENTER = SIZE / 2;
const ORBIT = 130;
const MAX_HOSTS_SHOWN = 10;

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Builds the host list this radar displays from two data sources:
 * - `adaptiveDelays` (job.stats) is the authoritative, complete set of
 *   hosts touched during the job, keyed by their learned politeness delay.
 * - `documents` (whatever page of the feed is currently loaded) is used
 *   only to approximate a per-host page count for node sizing — it's a
 *   sample, not a full count, if more pages exist than are loaded.
 */
function buildHostNodes(adaptiveDelays, documents) {
  const hosts = Object.keys(adaptiveDelays || {});
  if (hosts.length === 0) return [];

  const counts = {};
  for (const doc of documents || []) {
    const h = hostOf(doc.url);
    counts[h] = (counts[h] || 0) + 1;
  }

  const delayValues = hosts.map((h) => adaptiveDelays[h]);
  const baseline = Math.min(...delayValues);

  return hosts.slice(0, MAX_HOSTS_SHOWN).map((host) => {
    const delay = adaptiveDelays[host];
    const stressed = delay > baseline * 1.5 && delay > 1.2;
    return {
      host,
      count: counts[host] || 1,
      stressed,
    };
  });
}

export default function HostRadar({ adaptiveDelays, documents, active, selectedHost, onSelectHost }) {
  const nodes = useMemo(() => buildHostNodes(adaptiveDelays, documents), [adaptiveDelays, documents]);

  const maxCount = Math.max(1, ...nodes.map((n) => n.count));
  const overflow = Object.keys(adaptiveDelays || {}).length - nodes.length;

  return (
    <div style={styles.wrap}>
      <div style={styles.headerRow}>
        <span className="eyebrow">Host radar</span>
        {nodes.length > 0 && (
          <span style={styles.count}>
            {nodes.length} host{nodes.length === 1 ? '' : 's'}
            {overflow > 0 ? ` (+${overflow} more)` : ''}
          </span>
        )}
      </div>

      <svg width="100%" viewBox={`0 0 ${SIZE} ${SIZE}`} style={styles.svg}>
        {/* faint orbit ring */}
        <circle cx={CENTER} cy={CENTER} r={ORBIT} fill="none" stroke="var(--border)" strokeWidth="1" strokeDasharray="2 6" />

        {/* rotating sweep, only while a job is actively running */}
        {active && (
          <g className="radar-sweep" style={{ transformOrigin: `${CENTER}px ${CENTER}px` }}>
            <path
              d={`M ${CENTER} ${CENTER} L ${CENTER} ${CENTER - ORBIT} A ${ORBIT} ${ORBIT} 0 0 1 ${
                CENTER + ORBIT * Math.sin((Math.PI * 2) / 8)
              } ${CENTER - ORBIT * Math.cos((Math.PI * 2) / 8)} Z`}
              fill="var(--accent-green)"
              opacity="0.08"
            />
          </g>
        )}

        {/* spokes + host nodes */}
        {nodes.map((node, i) => {
          const angle = (i / nodes.length) * Math.PI * 2 - Math.PI / 2;
          const cx = CENTER + ORBIT * Math.cos(angle);
          const cy = CENTER + ORBIT * Math.sin(angle);
          const r = 7 + 11 * Math.sqrt(node.count / maxCount);
          const color = node.stressed ? 'var(--accent-amber)' : 'var(--accent-green)';
          const isSelected = selectedHost === node.host;

          return (
            <g key={node.host}>
              <line x1={CENTER} y1={CENTER} x2={cx} y2={cy} stroke="var(--border)" strokeWidth="1" opacity="0.5" />
              <g
                className="radar-node"
                onClick={() => onSelectHost(isSelected ? null : node.host)}
                style={{ cursor: 'pointer', transformOrigin: `${cx}px ${cy}px` }}
              >
                {isSelected && <circle cx={cx} cy={cy} r={r + 5} fill="none" stroke={color} strokeWidth="1.5" opacity="0.6" />}
                <circle cx={cx} cy={cy} r={r} fill={color} opacity={isSelected ? 1 : 0.75} />
                <text
                  x={cx}
                  y={cy + r + 14}
                  textAnchor="middle"
                  className="mono"
                  fontSize="9.5"
                  fill="var(--text-faint)"
                >
                  {node.host.length > 16 ? `${node.host.slice(0, 15)}…` : node.host}
                </text>
              </g>
            </g>
          );
        })}

        {/* center hub */}
        <circle cx={CENTER} cy={CENTER} r="26" fill="var(--panel-raised)" stroke="var(--accent-green)" strokeWidth="1.5" />
        {active && (
          <circle cx={CENTER} cy={CENTER} r="26" fill="none" stroke="var(--accent-green)" strokeWidth="1.5" className="radar-pulse" />
        )}
        <text x={CENTER} y={CENTER + 4} textAnchor="middle" className="mono" fontSize="16" fill="var(--accent-green)">
          ▲
        </text>
      </svg>

      {nodes.length === 0 && (
        <p style={styles.empty}>Hosts will appear here once a crawl starts fetching pages.</p>
      )}

      {selectedHost && (
        <button className="clear-filter-btn" style={styles.clearBtn} onClick={() => onSelectHost(null)}>
          Showing only <span className="mono">{selectedHost}</span> — clear
        </button>
      )}
    </div>
  );
}

const styles = {
  wrap: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 },
  headerRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' },
  count: { fontSize: 11, color: 'var(--text-faint)', fontFamily: 'var(--font-mono)' },
  svg: { maxWidth: 340, display: 'block' },
  empty: { fontSize: 12.5, color: 'var(--text-faint)', textAlign: 'center', maxWidth: 240, margin: '8px 0 0' },
  clearBtn: {
    fontSize: 11.5,
    color: 'var(--text-dim)',
    background: 'var(--panel-raised)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    padding: '6px 12px',
  },
};