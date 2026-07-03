import type { Bundle } from "../bundle/loader.js";

function tokenize(s: string): string[] {
  // Unicode-aware: \p{L}\p{N} keeps diacritic-heavy text (e.g. Vietnamese)
  // searchable; NFC first so composed/decomposed forms compare equal.
  return s.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function count(tokens: string[], term: string): number {
  let n = 0;
  for (const t of tokens) if (t === term) n++;
  return n;
}

export interface SearchHit {
  path: string;
  title: string;
  description: string;
  score: number;
  snippet: string;
}

export function search(
  bundle: Bundle,
  query: string,
  limit: number,
): SearchHit[] {
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0) return [];
  const hits: SearchHit[] = [];
  for (const c of bundle.concepts.values()) {
    const fm = c.frontmatter;
    const title = typeof fm.title === "string" ? fm.title : "";
    const description =
      typeof fm.description === "string" ? fm.description : "";
    const tags = Array.isArray(fm.tags) ? fm.tags.join(" ") : "";
    const type = typeof fm.type === "string" ? fm.type : "";
    const titleTokens = tokenize(`${title} ${type}`);
    const descTokens = tokenize(`${description} ${tags}`);
    const bodyTokens = tokenize(c.body);
    let score = 0;
    for (const t of terms) {
      score += count(titleTokens, t) * 5;
      score += count(descTokens, t) * 3;
      score += count(bodyTokens, t) * 1;
    }
    if (score > 0) {
      hits.push({
        path: c.path,
        title: title || c.path,
        description,
        score,
        snippet: snippetOf(c.body, terms),
      });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

function snippetOf(rawBody: string, terms: string[]): string {
  // Index into the same NFC form the terms were normalized to.
  const body = rawBody.normalize("NFC");
  const lower = body.toLowerCase();
  let idx = -1;
  for (const t of terms) {
    const i = lower.indexOf(t);
    if (i >= 0 && (idx < 0 || i < idx)) idx = i;
  }
  if (idx < 0) idx = 0;
  const start = Math.max(0, idx - 60);
  return body
    .slice(start, start + 160)
    .replace(/\s+/g, " ")
    .trim();
}
