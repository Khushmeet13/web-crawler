'use strict';

class SearchEngineExtractor {
  constructor() {
    this.name = 'search_engine';
  }
  extract(page, url) {
    return {
      url,
      title: page.title,
      description: page.metaDescription,
      headings: page.headings.slice(0, 10),
      snippet: page.cleanText.slice(0, 300),
      language: page.language,
      linkCount: page.links.length,
      indexedAt: new Date(),
    };
  }
}

class LLMTextExtractor {
  constructor(chunkWords = 400, overlapWords = 40) {
    this.name = 'llm_text';
    this.chunkWords = chunkWords;
    this.overlapWords = overlapWords;
  }

  _chunk(text) {
    const words = text.split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const step = Math.max(1, this.chunkWords - this.overlapWords);
    const chunks = [];
    for (let start = 0; start < words.length; start += step) {
      const piece = words.slice(start, start + this.chunkWords);
      if (piece.length) chunks.push(piece.join(' '));
      if (start + this.chunkWords >= words.length) break;
    }
    return chunks;
  }

  extract(page, url) {
    const chunks = this._chunk(page.cleanText);
    return {
      url,
      title: page.title,
      chunks,
      chunkCount: chunks.length,
      estimatedTokens: Math.round(page.cleanText.split(/\s+/).filter(Boolean).length * 1.3),
      language: page.language,
      extractedAt: new Date(),
    };
  }
}

class DataMiningExtractor {
  constructor() {
    this.name = 'data_mining';
  }
  extract(page, url) {
    return {
      url,
      metaTags: page.metaTags,
      structuredData: page.jsonLd,
      tables: page.tables,
      headings: page.headings,
      extractedAt: new Date(),
    };
  }
}

const REGISTRY = {
  search: SearchEngineExtractor,
  llm: LLMTextExtractor,
  data_mining: DataMiningExtractor,
};

function buildExtractors(mode) {
  if (mode === 'all') return Object.values(REGISTRY).map((Cls) => new Cls());
  const Cls = REGISTRY[mode];
  if (!Cls) throw new Error(`Unknown extraction mode: ${mode}`);
  return [new Cls()];
}

module.exports = { SearchEngineExtractor, LLMTextExtractor, DataMiningExtractor, buildExtractors };
