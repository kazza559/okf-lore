import type { Link } from "../types.js";

const LINK_RE = /\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

export function classify(href: string): Link["kind"] {
  if (/^(https?:|mailto:|ftp:)/i.test(href)) return "external";
  if (/^global:\/\//i.test(href)) return "global";
  if (
    href.endsWith(".md") ||
    href.startsWith("/") ||
    href.startsWith("./") ||
    href.startsWith("../")
  ) {
    return "internal";
  }
  return "unknown";
}

function normalize(p: string): string {
  const parts: string[] = [];
  for (const seg of p.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

export function resolveInternal(fromPath: string, href: string): string {
  const target = href.split("#")[0].split("?")[0];
  if (target.startsWith("/")) return normalize(target.slice(1));
  const dir = fromPath.includes("/")
    ? fromPath.slice(0, fromPath.lastIndexOf("/"))
    : "";
  return normalize((dir ? dir + "/" : "") + target);
}

export function extractLinks(body: string, fromPath: string): Link[] {
  const links: Link[] = [];
  let m: RegExpExecArray | null;
  LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(body)) !== null) {
    const target = m[2];
    const kind = classify(target);
    const link: Link = { target, text: m[1], kind };
    if (kind === "internal") link.resolved = resolveInternal(fromPath, target);
    links.push(link);
  }
  return links;
}
