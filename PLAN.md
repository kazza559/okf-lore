# Implementation Plan — okf-lore (for Claude Code)

> Đọc [`README.md`](./README.md) trước để nắm bối cảnh/ý tưởng. File này là kế hoạch triển khai.

## Context (vì sao xây cái này)

Claude Code mất tri thức theo mỗi context window. `CLAUDE.md` nạp-full (phình → giảm adherence),
`auto memory` per-repo/không-search/không-portable, và tài liệu *thối dần* khiến agent tệ đi. Đã có
`okf-atlas-mcp` làm **nửa đọc** (MCP consumer, read-only, stateless) và `okf-skills` làm nửa ghi
**mềm** (skills + CLAUDE.md, project-local). **Whitespace = một hệ tích hợp native: read (reuse) +
write/trigger/durable/global (mới), expose qua MCP, có kỷ luật chống-stale.** Mục tiêu của plan này là
xây đúng phần whitespace đó, tái dùng tối đa phần đã có.

**Nguyên tắc xuyên suốt:**
> **Detectable bằng máy → ENFORCE (hook/server). Không detectable → STEER (CLAUDE.md ngắn + tool
> description) + NUDGE.** Đừng đặt niềm tin vào CLAUDE.md mềm cho những gì có thể enforce.

---

## 1. Kiến trúc tổng quan

```
┌─────────────────────────── Claude Code session ───────────────────────────┐
│  CLAUDE.md (con trỏ NGẮN) ──┐                                              │
│  hooks: SessionStart / PostToolUse / Stop ──┐                             │
│                                              ▼                             │
│   model ── tự gọi MCP tools (native) ──►  okf-lore (MCP server)            │
└───────────────────────────────────────────────┬───────────────────────────┘
                                                 │
        ┌──────────── READ core (tự viết — tham khảo atlas) ──┐
        │  parser → concept graph → lexical/FTS → validate     │
        │  tools: search/get/index/neighbors/backlinks/list    │
        └───────────────────────────────────────────────────────┘
        ┌──────────── WRITE layer (MỚI) ───────────────────────┐
        │  write/update/deprecate · validate-on-write ·         │
        │  provenance bắt buộc · append log.md · single-writer  │
        └───────────────────────────────────────────────────────┘
                                                 │
                 Storage (canonical, git-backed, markdown OKF v0.1)
                 project:  ./.okf/        global: ~/.okf/
                 index FTS: rebuildable, disposable
```

- **Storage = OKF bundle thuần** (portable). Markdown là canonical; index FTS là phái sinh, rebuild
  được. Project bundle `./.okf/`, global bundle `~/.okf/`.
- **Read core (tự viết từ đầu)**: parser frontmatter+links → concept graph in-memory → lexical/FTS
  → validator §9 → bộ tool đồ thị. Tham khảo `okf-atlas-mcp` để hiểu thiết kế, **không fork**. Loader
  **local-first** (đọc `./.okf/` trên đĩa, không kéo repo remote tùy ý — security).
- **Write layer (mới)**: thêm tool ghi + kỷ luật. **Validate chạy ngay trong write**, lỗi trả về cho
  LLM tự sửa **trước khi** chạm đĩa.
- **Serving**: một MCP server expose cả read + write. Model tự gọi như tool (native), không phải lệnh user.
- **Triggering**: hooks (deterministic) + CLAUDE.md con-trỏ + tool description (model-judged) + human gate.

**Ngôn ngữ (đã chốt): TypeScript/Node** — MCP SDK trưởng thành + ecosystem markdown/YAML + phân phối
`npx` cross-platform (hợp Windows). Dùng thư viện nền tảng (MCP SDK, parser YAML/markdown, lib FTS) là
bình thường — "tự làm" nghĩa là **logic OKF / graph / serving do ta viết**, không copy project khác.
MVP index **in-memory**; thêm **SQLite FTS5** persistent ở Phase 2 nếu cần.

---

## 2. Bộ tool MCP (surface)

| Tool | R/W | Mục đích | Guardrail |
|---|---|---|---|
| `okf_get_index` | R | router/mục lục (progressive disclosure) | rẻ, gọi ở SessionStart hook |
| `okf_list_concepts` | R | liệt kê lọc type/tag/limit/offset | — |
| `okf_search_concepts` | R | FTS/lexical, trả title+desc+path | có `limit`, tránh đổ cả wiki |
| `okf_get_concept` | R | đọc 1 concept + links + **backlinks** | — |
| `okf_get_neighbors` | R | traverse graph theo direction+depth | depth có trần |
| `okf_get_backlinks` | R | ai trỏ tới concept | — |
| `okf_write` | W | tạo/cập-nhật concept | **validate-on-write**; **provenance bắt buộc**; auto `timestamp`; append `log.md`; single-writer |
| `okf_deprecate` | W | đánh `status: superseded`, link bản mới | **không xoá file**; ghi log |
| `okf_lint` | R | orphan / broken-link / **stale (timestamp vs commit)** / contradiction | trả **review queue**, không auto-fix |
| `okf_drop` *(tùy chọn)* | W | xoá cứng | **chỉ human-approved**, không nằm trong DoD tự động |

> Mỗi tool description phải nói rõ **"khi nào gọi"** — đây là nơi chứa policy (không nhồi vào CLAUDE.md).

---

## 3. Chính sách trigger — `hook event → tool → guardrail` (phần linh hồn)

| Thao tác | Điều kiện trigger | Cơ chế (firing) | Tool | Guardrail |
|---|---|---|---|---|
| **Router** | mỗi session | `SessionStart` hook (deterministic) → `additionalContext` | `okf_get_index` | chỉ bơm mục lục (~vài trăm token), không bơm nội dung |
| **Retrieve** | trước task đụng module/API/DB/metric đã document | **model-judged** (tool desc) | `okf_search_concepts` → `okf_get_concept` | có ngưỡng/limit; chỉ search khi router cho thấy concept tồn tại → tránh token-burn |
| **Retrieve (mạnh)** *(tùy chọn)* | prompt high-signal | `UserPromptSubmit` hook | `okf_search_concepts` | chỉ chèn nếu score > ngưỡng (tránh nhiễu); mặc định off |
| **Ghi mới** | tri thức **bền + không suy ra từ code** (ADR có lý do, domain rule, gotcha) | `Stop`/`SessionEnd` hook **nudge** → model đề xuất → human/gate duyệt | `okf_write` | **provenance bắt buộc**; không document thứ đã có trong code/git |
| **Refresh** | file mà concept mô tả (`resource`) vừa bị Edit/Write | **`PostToolUse` (deterministic)**: match `resource`→path | `okf_write` | bump `timestamp` + append `log.md`; **đây là trigger đáng tin nhất** vì là match đường dẫn |
| **Supersede** | concept mâu thuẫn/đảo quyết định | `okf_lint` detect → review | `okf_deprecate` | **không overwrite/xoá**; giữ lịch sử; route review, không auto-resolve |
| **Validate** | mọi lần ghi | **server-side** trong `okf_write` | (nội bộ) | lỗi → trả LLM sửa trước khi chạm đĩa |

**Sự thật cần ghi nhớ:** hệ này **xác suất**, không đảm bảo tuyệt đối. Trigger model-judged sẽ có lúc bị
quên → các **hook deterministic là xương sống** cho ca phát hiện được bằng máy (session start, file
edit, session end). Ca không phát hiện được (insight nảy giữa chat) dựa vào model + nudge cuối session.

---

## 4. Concept model cho code

**Project bundle `./.okf/`:**
```
.okf/
├── index.md                 # router (không frontmatter)
├── log.md                   # lịch sử, mới nhất trên cùng
├── decisions/               # type: Architecture Decision (ADR — lý do, alternative)
├── services/  (hoặc modules/)  # type: Service/Module — contract, I/O, resource→path
├── references/              # type: Reference — metrics, joins, enum, gotcha
└── domain/                  # type: Domain Concept — business rule/entity
```
**Global bundle `~/.okf/`:** types `Convention`, `Playbook`, `Tooling`, `Domain` (tái dùng xuyên repo).

**Frontmatter** (OKF v0.1): bắt buộc `type`; khuyến nghị `title`, `description`, `resource`
(URI/đường dẫn file → dùng cho trigger refresh), `tags`, `timestamp`. Mở rộng riêng: `status`
(`active`/`superseded`), `supersedes`/`superseded_by`, `provenance`/citation.

---

## 5. Global ↔ project tiering — "Knowledge Mesh" *(Phase 2+, org-scale — KHÔNG thuộc MVP)*

> **Đóng khung rõ:** tầng này chỉ đáng đầu tư khi bạn có **nhiều dự án chung nền tảng/nghiệp vụ**. Với
> 1 repo hoặc solo thì **thừa**. Rủi ro lớn nhất là thiết kế cả mesh trước khi validate rằng OKF của
> *một* repo có được dùng → **project-first (Phase 1)**; mesh là Phase-2 **có điều kiện**.

**Mô hình:** một **Global Research OKF Store** (repo riêng: RFCs, tech-stack standards, domain models,
kết quả R&D) — **read-only** với agent đang làm ở project. Project bundle chỉ **tham chiếu** tới nó.
Giá trị: agent kế thừa "the Why" (macro-context) trước khi viết dòng code đầu tiên.

**5.1 Tham chiếu — `extends` frontmatter (hợp OKF, custom key).** Local concept không chép lại global,
mà khai báo:
```yaml
type: Service
title: Authentication Service
extends: "global://security/oauth2-specification.md"
---
# Đặc thù dự án (override)
- Token hết hạn 15 phút (đặc thù hoá Global Standard: 1h).
```

**5.2 Resolution — LAZY/JIT, có precedence (đừng eager-merge).** Khi retrieve, server trả *local
concept + pointer + status global + summary ngắn*; **full body global chỉ nạp khi agent gọi
`okf_read(global://…)`**. Khi có override, trình bày rõ thứ tự ưu tiên ("Project override: 15 phút —
đặc thù hoá global: 1h"), **không nối thô** hai nguồn (tránh agent chọn sai + đốt token).

**5.3 Write gate — global READ-ONLY từ project.** `okf_write`/`okf_deprecate` **từ chối** scope global.
Đóng góp ngược → xuất `proposed_global_change.md` / issue → **người duyệt** merge vào Global Store.
(Agent project-scope tự sửa global = phá context N dự án khác.)

**5.4 Sync — chọn MỘT theo quy mô.** *Local-first* (khuyên cho nhỏ): clone Global Store về `~/.okf/`,
`git pull` refresh — lưu ý clone có thể **tự stale 2 tầng** (target đổi status + clone tụt HEAD).
*Org-scale*: global service/API có versioning. **Không** giả định có cả hai miễn phí.

**5.5 Cross-store lint.** `okf_lint` kiểm các `global://` URI còn resolve không + status
(active/superseded/deprecated) → cảnh báo cập nhật reference. Chỉ bền vì Global Store
**supersede-not-delete**: v1 không biến mất mà thành `status: superseded` trỏ sang v2 → ref cũ vẫn
resolve, lint báo "có bản mới" (như package pin + deprecation warning).

**5.6 Caveat portability.** `global://`/`extends` là extension của **serving-layer ta**, không phải OKF
chuẩn → consumer OKF thuần (okf-skills, Google Catalog) sẽ bỏ qua (degrade gracefully). Chấp nhận được,
nhưng đụng nhẹ lời hứa "no lock-in".

**`scope` param:** `okf_search`/`okf_get_*` nhận `scope: project | global | all`.

---

## 6. Phân rã theo phase

### Phase 1 — MVP (project-only, chứng minh native JIT + write có kỷ luật)
1. **Viết read core từ đầu**: loader local-first (`./.okf/`), parser frontmatter+links, concept graph
   in-memory, lexical search, validator §9; expose bộ tool đọc + `okf_validate`. (Tham khảo atlas để hiểu, **không fork**.)
2. Thêm **`okf_write`** với **validate-on-write** (reuse `okf_validate.py`/W4G1) + **provenance bắt buộc**
   + auto `timestamp` + append `log.md`.
3. **`SessionStart` hook** bơm router (`okf_get_index`) qua `additionalContext`.
4. **`CLAUDE.md` con-trỏ ngắn** (≤ ~15 dòng): "có OKF catalog qua MCP; tra trước khi đụng vùng đã
   document; ghi sau thay đổi bền; chi tiết ở tool description."
5. Seed `.okf/` mẫu cho chính repo này (decisions/, services/) để dogfood.
6. Test end-to-end (mục 8).

### Phase 2 — Global tier + refresh deterministic
7. Tầng global (xem §5, Phase-2 **có điều kiện**): clone Global Store → `~/.okf/` (read-only),
   `extends` resolution **lazy** + `scope`, **write gate** + proposal flow.
8. **`PostToolUse` hook**: index `resource→path`, phát hiện file vừa sửa có concept → nhắc `okf_write`.
9. (Tùy chọn) chuyển index sang **SQLite FTS5** persistent nếu in-memory không đủ.

### Phase 3 — Anti-stale + interop
10. **`okf_lint`**: stale (timestamp vs commit), orphan, broken-link, contradiction → review queue;
    **cross-store** (`global://` còn resolve? status active/superseded/deprecated?).
11. **`okf_deprecate`** (supersede) + `Stop` hook nudge capture.
12. Visualizer (reuse Cytoscape) + export Google Catalog qua `mdcode` (nếu cần).

---

## 7. Reference map (đọc để HIỂU, tự implement)

> Ta **không fork/copy code**. Các nguồn dưới đây chỉ để **hiểu ý tưởng & checks**, rồi tự viết lại.
> Theo **chuẩn OKF v0.1** thì không phải "fork" — đó là conform một spec.

| Cần | Đọc tham khảo | Ghi chú |
|---|---|---|
| Read core (parser/graph/lexical/tools) | `rodcar/okf-atlas-mcp` | học thiết kế, **tự viết từ đầu** |
| Validate §9 | `okf-skills/okf_validate.py`, `W4G1/okf` | học checks deterministic, tự implement làm write-time guard |
| Conformance + concept types code | OKF `SPEC.md` (chuẩn) + `okf-skills/examples` | **bám chuẩn** OKF v0.1 để interoperate (theo spec ≠ fork) |
| Visualizer | Google `viz.html` (ý tưởng) | tự dựng bằng Cytoscape (library) |

---

## 8. Verification (test end-to-end)

1. **Build + cấu hình MCP** trong Claude Code (`mcpServers`), trỏ tới server đã build.
2. **Read**: tạo `.okf/` mẫu → gọi `okf_get_index`, `okf_search_concepts`, `okf_get_concept`,
   `okf_get_neighbors` → trả đúng concept + backlinks.
3. **Validate-on-write**: gọi `okf_write` với frontmatter thiếu `type`/thiếu provenance → **server từ
   chối**, trả lỗi để sửa; gọi lại hợp lệ → ghi + `timestamp` + entry trong `log.md`.
4. **Router hook**: mở session mới → xác nhận mục lục được inject (system-reminder), **không** kèm nội
   dung concept.
5. **Refresh trigger (Phase 2)**: Edit một file có concept trỏ `resource` tới nó → `PostToolUse` nhắc
   cập nhật concept.
6. **Supersede (Phase 3)**: deprecate một concept → file **vẫn còn**, `status: superseded`, có link
   sang bản mới, có entry log. Kiểm `okf_drop` **không** chạy tự động.
7. **Stale lint (Phase 3)**: chỉnh `timestamp` về quá khứ so với commit → `okf_lint` cờ nó vào review.
8. **Token check**: so context startup trước/sau — router phải rẻ, không nạp full bundle.

---

## 9. Rủi ro & quyết định còn mở

**Rủi ro:** (a) adherence của trigger model-judged là *xác suất* → bù bằng hook deterministic;
(b) doc rot → lint + supersede + provenance; (c) token-burn nếu search bừa → ngưỡng/limit + router;
(d) bảo mật bundle remote → local-first; (e) overlap với `auto memory` → chỉ đáng làm nếu thực sự cần
global/portable/search (đã xác nhận chọn MCP nên ở nhóm này).

**Quyết định còn mở:** in-memory vs FTS5; **mô hình sync global (local-clone vs API)**; có thêm
embeddings về sau không; `okf_drop` có cần tồn tại không (mặc định: chỉ supersede). *(Đã chốt: tên
**okf-lore**; ngôn ngữ **TypeScript**; read core **tự viết từ đầu**, không fork; global = Phase-2
org-scale có điều kiện.)*
