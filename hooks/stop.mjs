#!/usr/bin/env node
// Stop hook: the deterministic backstop for the write-trigger gap.
//
// PostToolUse catches staleness (an edited file whose `resource` is documented).
// But knowledge that emerges WITHOUT editing code has no file path to detect:
//   - an insight mid-conversation (a decision + rationale, a domain rule, a gotcha)
//   - a RESEARCH-ONLY session (reading lots of docs / another MCP server, no edits)
// The latter is exactly the case the original Stop hook missed: it only fired
// when code was edited. Now it also fires on a research-heavy session.
//
// At session end, if real work happened (code edits OR heavy research) but
// nothing was captured in okf-lore, nudge once. Blocking the stop with a reason
// is the only way a Stop hook reaches the model. Guarded so it fires at most
// once and never on routine/no-op sessions.
import { scanTranscript, shouldNudge, CAPTURE_GUIDANCE } from "./lib.mjs";

let input = "";
for await (const chunk of process.stdin) input += chunk;
let data = {};
try {
  data = JSON.parse(input || "{}");
} catch {
  process.exit(0);
}

// Avoid loops: if this stop is already the result of a prior Stop-hook block,
// let it stop.
if (data.stop_hook_active) process.exit(0);
if (!data.transcript_path) process.exit(0);

const scan = await scanTranscript(data.transcript_path);
if (!shouldNudge(scan)) process.exit(0);

const lead = scan.editedCode
  ? "Before ending: you edited code this session but recorded nothing in the okf-lore catalog."
  : "Before ending: this was a research-heavy session (many doc/MCP reads) but nothing was recorded in the okf-lore catalog.";

process.stdout.write(
  JSON.stringify({ decision: "block", reason: `${lead}\n${CAPTURE_GUIDANCE}` }),
);
