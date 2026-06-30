#!/usr/bin/env node
// PreCompact hook: capture durable knowledge BEFORE the context is summarized.
//
// Auto-compaction fires when the context window fills — precisely the moment
// research detail is about to be lost to a summary. A research-heavy session can
// run far past a single turn, so waiting for the Stop hook risks losing specifics
// to compaction first. PreCompact cannot inject additionalContext (per the hook
// spec); the ONLY way to reach the model is to block compaction with a reason.
//
// So we block ONCE per session to let the model capture first, then allow
// compaction. Two guards prevent a block loop:
//   - if the model already captured (okf_write seen) → allow.
//   - a per-session marker file → block at most once, even if the model decides
//     nothing was worth capturing.
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanTranscript, shouldNudge, CAPTURE_GUIDANCE } from "./lib.mjs";

let input = "";
for await (const chunk of process.stdin) input += chunk;
let data = {};
try {
  data = JSON.parse(input || "{}");
} catch {
  process.exit(0);
}
if (!data.transcript_path) process.exit(0);

const scan = await scanTranscript(data.transcript_path);
if (!shouldNudge(scan)) process.exit(0);

// Fire at most once per session so we never block compaction in a loop.
const marker = path.join(
  os.tmpdir(),
  `okf-precompact-${data.session_id || "nosession"}.flag`,
);
try {
  await fs.access(marker);
  process.exit(0); // already nudged this session
} catch {
  // not nudged yet
}
try {
  await fs.writeFile(marker, new Date().toISOString());
} catch {
  // best effort; if we can't write the marker, still nudge once below
}

const lead =
  "Context is about to be compacted (summarized) — research detail from this session may be lost.";
process.stdout.write(
  JSON.stringify({ decision: "block", reason: `${lead}\n${CAPTURE_GUIDANCE}` }),
);
