/**
 * A small, dependency-free JSON syntax highlighter. Regex-based on purpose —
 * this only ever receives JSON.stringify output from our own extractors, so
 * it doesn't need to handle arbitrary untrusted input.
 */
function tokenize(json) {
  const pattern = /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(\.\d+)?([eE][+-]?\d+)?)/g;
  const parts = [];
  let lastIndex = 0;
  let match;

  // eslint-disable-next-line no-cond-assign
  while ((match = pattern.exec(json)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ text: json.slice(lastIndex, match.index), cls: 'plain' });
    }
    const token = match[0];
    let cls = 'number';
    if (/^"/.test(token)) {
      cls = /:$/.test(token) ? 'key' : 'string';
    } else if (/true|false/.test(token)) {
      cls = 'boolean';
    } else if (/null/.test(token)) {
      cls = 'null';
    }
    parts.push({ text: token, cls });
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < json.length) {
    parts.push({ text: json.slice(lastIndex), cls: 'plain' });
  }
  return parts;
}

export default function JsonPreview({ data }) {
  const json = JSON.stringify(data, null, 2);
  const parts = tokenize(json);

  return (
    <pre className="mono" style={styles.pre}>
      {parts.map((part, i) => (
        <span key={i} style={styles[part.cls]}>
          {part.text}
        </span>
      ))}
    </pre>
  );
}

const styles = {
  pre: {
    background: 'var(--panel-raised)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    padding: 12,
    margin: 0,
    fontSize: 12,
    lineHeight: 1.6,
    overflowX: 'auto',
    whiteSpace: 'pre',
  },
  plain: { color: 'var(--text-dim)' },
  key: { color: 'var(--accent-blue)' },
  string: { color: 'var(--accent-green)' },
  number: { color: 'var(--accent-amber)' },
  boolean: { color: 'var(--accent-coral)' },
  null: { color: 'var(--text-faint)' },
};
