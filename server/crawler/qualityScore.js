'use strict';

/**
 * Scores how usable a page's extracted text is for LLM training data —
 * the same kind of signal real data-curation pipelines (FineWeb,
 * RefinedWeb-style filtering) compute before a document is allowed into
 * a training corpus. Cheap, dependency-free heuristics only — no ML
 * model download needed, which matters for offline/sandboxed use.
 *
 * Returns a 0–1 score plus the individual signals, so a downstream
 * pipeline can threshold on the composite score OR inspect why a page
 * scored the way it did.
 */

const COMMON_ENGLISH_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'to',
  'of', 'in', 'on', 'for', 'with', 'this', 'that', 'it', 'as', 'by', 'at',
  'be', 'from', 'has', 'have', 'not', 'you', 'we', 'they', 'he', 'she',
]);

function tokenize(text) {
  return (text.toLowerCase().match(/[a-z']+/g) || []);
}

/** Ratio of extracted (boilerplate-stripped) text to raw page text.
 * Very low ratios mean the page was mostly nav/ads/footer with little
 * substance; very high ratios (near 1.0) can mean boilerplate stripping
 * failed to remove anything, which is also worth flagging. */
function boilerplateRatio(cleanText, rawText) {
  if (!rawText || rawText.length === 0) return 0;
  return Math.min(1, cleanText.length / rawText.length);
}

/** Word-repetition ratio — a crude but effective keyword-stuffing /
 * spam detector. Natural writing rarely repeats the same word more than
 * a few times per hundred words; SEO spam and auto-generated pages often
 * do. Returns the fraction of words that are NOT repeats of a word seen
 * in the previous 20-word window. */
function repetitionScore(tokens) {
  if (tokens.length < 20) return 1; // too short to judge meaningfully
  const WINDOW = 20;
  let repeats = 0;
  for (let i = WINDOW; i < tokens.length; i++) {
    const window = tokens.slice(i - WINDOW, i);
    if (window.includes(tokens[i])) repeats++;
  }
  const checked = tokens.length - WINDOW;
  return checked > 0 ? 1 - repeats / checked : 1;
}

/** Extremely lightweight "does this look like real English prose"
 * check — the fraction of tokens that are common English function
 * words. Not a real language-ID model, but catches the common failure
 * modes cheaply: keyword lists, code dumps, or non-English text
 * mis-served as the default extraction target. */
function languageConfidence(tokens) {
  if (tokens.length === 0) return 0;
  const sampleSize = Math.min(tokens.length, 500);
  const sample = tokens.slice(0, sampleSize);
  const commonCount = sample.filter((t) => COMMON_ENGLISH_WORDS.has(t)).length;
  // Natural English prose typically has 25-40% function words. Scale a
  // 0-1 confidence score around that expected band rather than just
  // returning the raw ratio.
  const ratio = commonCount / sampleSize;
  return Math.max(0, Math.min(1, ratio / 0.25));
}

/** Average word length — very short (e.g. "a a a a a") or very long
 * (e.g. minified code, hashes) average lengths both indicate low-value
 * text for a general-purpose LLM corpus. */
function averageWordLengthScore(tokens) {
  if (tokens.length === 0) return 0;
  const avgLen = tokens.reduce((sum, t) => sum + t.length, 0) / tokens.length;
  // Natural English averages ~4.5-5 characters/word. Penalize distance
  // from that band.
  const distance = Math.abs(avgLen - 4.7);
  return Math.max(0, 1 - distance / 6);
}

function scoreContentQuality(cleanText, rawText) {
  const tokens = tokenize(cleanText);

  const signals = {
    boilerplateRatio: boilerplateRatio(cleanText, rawText),
    repetitionScore: repetitionScore(tokens),
    languageConfidence: languageConfidence(tokens),
    wordLengthScore: averageWordLengthScore(tokens),
    wordCount: tokens.length,
  };

  // Too-short pages can't be judged reliably on the text-shape signals —
  // score them low but don't let a false-positive spam signal dominate.
  if (tokens.length < 30) {
    return { score: 0.2, signals, reason: 'too_short' };
  }

  const weights = {
    boilerplateRatio: 0.15, // some signal, but a low-nav page can legitimately have a low ratio
    repetitionScore: 0.35, // strongest spam/junk signal
    languageConfidence: 0.35,
    wordLengthScore: 0.15,
  };

  const score =
    signals.boilerplateRatio * weights.boilerplateRatio +
    signals.repetitionScore * weights.repetitionScore +
    signals.languageConfidence * weights.languageConfidence +
    signals.wordLengthScore * weights.wordLengthScore;

  return { score: Math.round(score * 1000) / 1000, signals, reason: null };
}

module.exports = { scoreContentQuality, tokenize };
