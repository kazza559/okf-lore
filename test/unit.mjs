// Unit tests for the Phase-1 read core + write discipline (imports the built
// dist/, so run `npm run build` first — `npm test` does this for you).
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classify, resolveInternal } from "../dist/parser/links.js";
import { parseDoc } from "../dist/parser/frontmatter.js";
import { loadBundle, clearBundleCache } from "../dist/bundle/loader.js";
import {
  getNeighbors,
  getBacklinks,
  getOutgoing,
} from "../dist/graph/graph.js";
import { search } from "../dist/search/lexical.js";
import {
  validateForWrite,
  validateBundle,
} from "../dist/validate/validator.js";
import { writeConcept } from "../dist/tools/write.js";
import { deprecateConcept } from "../dist/tools/deprecate.js";

const results = [];
const check = (name, cond, detail = "") =>
  results.push({ name, ok: !!cond, detail });
const fm = (root, rel) => parseDoc(readFileSync(join(root, rel), "utf8")).data;

// --- links: classify + resolveInternal ---
check("classify external", classify("https://x.com") === "external");
check("classify global", classify("global://a.md") === "global");
check("classify internal abs", classify("/a/b.md") === "internal");
check("classify internal rel", classify("./c.md") === "internal");
check("classify unknown", classify("nope") === "unknown");
check(
  "resolve abs",
  resolveInternal("decisions/a.md", "/services/b.md") === "services/b.md",
);
check(
  "resolve up",
  resolveInternal("decisions/a.md", "../services/b.md") === "services/b.md",
);
check(
  "resolve sibling",
  resolveInternal("decisions/a.md", "b.md") === "decisions/b.md",
);

// --- validateForWrite: type + provenance gates (core Phase 1) ---
check(
  "validate ok",
  validateForWrite({ type: "X", provenance: "p" }, "body").every(
    (i) => i.severity !== "error",
  ),
);
check(
  "validate rejects missing type",
  validateForWrite({ provenance: "p" }, "body").some(
    (i) => i.severity === "error" && /type/.test(i.message),
  ),
);
check(
  "validate rejects missing provenance",
  validateForWrite({ type: "X" }, "body").some(
    (i) => i.severity === "error" && /provenance/.test(i.message),
  ),
);

// --- graph + lexical over a real loaded bundle ---
const broot = mkdtempSync(join(tmpdir(), "okf-unit-b-"));
const w = (rel, body) => {
  const p = join(broot, rel);
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, body);
};
w(
  "a.md",
  `---\ntype: T\ntitle: Alpha auth\nprovenance: x\n---\nlinks to [b](/b.md)\n`,
);
w(
  "b.md",
  `---\ntype: T\ntitle: Beta\nprovenance: x\n---\nthe word auth in body only\n`,
);
w(
  "c.md",
  `---\ntype: T\ntitle: Gamma\nprovenance: x\n---\npoints to [a](/a.md)\n`,
);
const bundle = await loadBundle(broot);
check("getOutgoing a→b", getOutgoing(bundle, "a.md").includes("b.md"));
check("getBacklinks a←c", getBacklinks(bundle, "a.md").includes("c.md"));
const nb = getNeighbors(bundle, "a.md", 1).map((n) => n.path);
check("neighbors of a at depth 1", nb.includes("b.md") && nb.includes("c.md"));
const hits = search(bundle, "auth", 5);
check(
  "lexical: title weight beats body",
  hits.length >= 2 && hits[0].path === "a.md",
  hits.map((h) => `${h.path}:${h.score}`).join(","),
);

// --- lexical: Unicode tokenizer (Vietnamese; regression for review finding 1) ---
w(
  "vi.md",
  `---\ntype: T\ntitle: Quyết định kiến trúc\nprovenance: x\n---\nchúng ta dùng Redis làm cache chính\n`,
);
const vbundle = await loadBundle(broot);
const viHits = search(vbundle, "kiến trúc", 5);
check(
  "lexical: Vietnamese diacritics searchable",
  viHits.length === 1 && viHits[0].path === "vi.md",
  viHits.map((h) => h.path).join(","),
);
check(
  "lexical: Vietnamese body term searchable",
  search(vbundle, "dùng Redis", 5).some((h) => h.path === "vi.md"),
);
check(
  "lexical: NFD query matches NFC text",
  search(vbundle, "kiến trúc".normalize("NFD"), 5).some(
    (h) => h.path === "vi.md",
  ),
);

// --- loadBundle: mtime+size cache (review finding 2) ---
clearBundleCache();
const first = await loadBundle(broot);
const second = await loadBundle(broot);
check(
  "cache: unchanged file reuses the parsed concept object",
  first.concepts.get("a.md") === second.concepts.get("a.md"),
);
w(
  "a.md",
  `---\ntype: T\ntitle: Alpha auth v2\nprovenance: x\n---\nlinks to [b](/b.md) and more words now\n`,
);
const third = await loadBundle(broot);
check(
  "cache: changed file is re-parsed",
  third.concepts.get("a.md") !== second.concepts.get("a.md") &&
    third.concepts.get("a.md").frontmatter.title === "Alpha auth v2",
);
w("new.md", `---\ntype: T\ntitle: Newcomer\nprovenance: x\n---\nfresh\n`);
const fourth = await loadBundle(broot);
check("cache: new file appears", fourth.concepts.has("new.md"));
rmSync(join(broot, "new.md"));
const fifth = await loadBundle(broot);
check("cache: deleted file disappears", !fifth.concepts.has("new.md"));

// --- validateBundle: conformance + broken link ---
const vroot = mkdtempSync(join(tmpdir(), "okf-unit-v-"));
writeFileSync(join(vroot, "notype.md"), `---\ntitle: no type\n---\nbody\n`);
writeFileSync(
  join(vroot, "broken.md"),
  `---\ntype: T\nprovenance: x\n---\nsee [x](/missing.md)\n`,
);
const vissues = await validateBundle(await loadBundle(vroot));
check(
  "validateBundle flags missing type",
  vissues.some((i) => i.severity === "error" && /type/.test(i.message)),
);
check(
  "validateBundle warns broken link",
  vissues.some((i) => i.severity === "warning" && /Broken/.test(i.message)),
);

// --- writeConcept MERGE-on-update (regression for finding B) ---
const wroot = mkdtempSync(join(tmpdir(), "okf-unit-w-"));
const c1 = await writeConcept(wroot, {
  path: "d.md",
  type: "Decision",
  provenance: "p1",
  body: "v1",
  resource: "src/x.ts",
});
check(
  "create ok + status active",
  c1.ok === true && fm(wroot, "d.md").status === "active",
);
await deprecateConcept(wroot, {
  path: "d.md",
  supersededBy: "e.md",
  reason: "old",
});
const before = fm(wroot, "d.md");
check(
  "deprecate set superseded + superseded_by",
  before.status === "superseded" && before.superseded_by === "e.md",
);
const upd = await writeConcept(wroot, {
  path: "d.md",
  type: "Decision",
  provenance: "p2",
  body: "v2",
});
const after = fm(wroot, "d.md");
check("update PRESERVES superseded status", after.status === "superseded");
check("update PRESERVES superseded_by", after.superseded_by === "e.md");
check("update PRESERVES untouched resource", after.resource === "src/x.ts");
check("update applies new provenance", after.provenance === "p2");
check(
  "update warns about superseded edit",
  Array.isArray(upd.issues) &&
    upd.issues.some((i) => /superseded/i.test(i.message)),
);

[broot, vroot, wroot].forEach((d) =>
  rmSync(d, { recursive: true, force: true }),
);

let failed = 0;
for (const r of results) {
  const tag = r.ok ? "PASS" : "FAIL";
  if (!r.ok) failed++;
  console.log(`[${tag}] ${r.name}${r.detail ? " — " + r.detail : ""}`);
}
console.log(`\n${results.length - failed}/${results.length} passed (unit)`);
process.exit(failed === 0 ? 0 : 1);
