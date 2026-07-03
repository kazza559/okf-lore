---
description: Distill this session's research into okf-lore concepts (agent drafts, you review)
argument-hint: "[optional topic to focus on]"
---
Capture the DURABLE, non-derivable knowledge from this conversation into the okf-lore catalog — drafting first for my review, never writing silently.

If a topic is provided, focus on it: $ARGUMENTS

Steps:
1. Distill what we learned into a SHORT proposed list of concepts (bundle path, type, one-line summary each). Prefer type `Reference` for docs/specs, `Domain Concept` for business rules, `Playbook` for repeatable procedures, `Architecture Decision` for decisions + rationale.
2. Run `okf_search_concepts` on each topic first to avoid duplicates — update or `okf_deprecate`/supersede instead of re-creating.
3. SHOW me the proposed list and wait for my go-ahead (I may trim it). Do not write anything yet.
4. On my confirmation, `okf_write` each: `provenance` is REQUIRED (cite the internal doc id / MCP tool / URL); if the source is a URL, also set `resource` + `last_verified` (today) + `freshness_days`. Link related concepts, then run `okf_lint` and report the result.

Skip anything ephemeral, routine, or already obvious in the code.
