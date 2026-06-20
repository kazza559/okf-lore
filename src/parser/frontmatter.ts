import matter from "gray-matter";

export interface ParsedDoc {
  data: Record<string, unknown>;
  body: string;
  /** Whether the document actually opened with a `---` frontmatter block. */
  hasFrontmatter: boolean;
}

export function parseDoc(raw: string): ParsedDoc {
  const hasFrontmatter = /^---\r?\n/.test(raw);
  const parsed = matter(raw);
  return {
    data: parsed.data as Record<string, unknown>,
    body: parsed.content,
    hasFrontmatter,
  };
}

export function stringifyDoc(
  data: Record<string, unknown>,
  body: string,
): string {
  return matter.stringify(body, data);
}
