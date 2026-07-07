const BASE_URL = 'http://localhost:5001/api';

async function handleResponse(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data;
}

export async function startCrawl({ seeds, mode, maxPages, maxDepth, concurrency }) {
  const res = await fetch(`${BASE_URL}/crawl`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seeds, mode, maxPages, maxDepth, concurrency }),
  });
  return handleResponse(res);
}

export async function getCrawlStatus(jobId) {
  const res = await fetch(`${BASE_URL}/crawl/${jobId}`);
  return handleResponse(res);
}

export async function getDocuments({ mode, limit = 20, skip = 0 } = {}) {
  const params = new URLSearchParams({ limit, skip, ...(mode ? { mode } : {}) });
  const res = await fetch(`${BASE_URL}/documents?${params.toString()}`);
  return handleResponse(res);
}
