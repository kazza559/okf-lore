# okf-lore

> **okf-lore** — *"project lore": kho tri thức tích luỹ của dự án.* Một **tầng serving cục bộ, native** giúp Claude Code có một
> **đồ thị tri thức tự bảo trì** về dự án của bạn — theo chuẩn **Open Knowledge Format (OKF)** —
> được expose qua **MCP** để agent **tự đọc và ghi**, không cần gõ lệnh, không phình context.

---

## TL;DR

Claude Code quên sạch sau mỗi context window. Hai cách giữ tri thức hiện tại đều có giới hạn:
`CLAUDE.md` **luôn nạp full** (dài → ăn context + giảm tuân thủ), còn `auto memory` thì **per-repo,
không global, không search, không portable**. Tài liệu thì *thối dần* (stale-but-confident làm agent
**tệ đi** theo thời gian).

Project này dựng một **"Knowledge Catalog thu nhỏ" chạy local**: lưu tri thức dưới dạng **OKF bundle**
(markdown + YAML frontmatter, git-backed, portable), và phục vụ nó qua một **MCP server** mà Claude Code
**tự gọi trong vòng lặp làm việc** — đọc đúng lát cần (JIT), ghi lại khi có tri thức bền, và **được
enforce kỷ luật** (provenance bắt buộc, supersede thay vì xoá, chống stale). Phần "linh hồn" không phải
format hay CRUD, mà là **chính sách "khi nào" trigger** — thứ chưa ai làm tích hợp.

---

## Ý tưởng ra đời (origin)

Project là sự **hội tụ của 3 dòng tư tưởng** vừa xuất hiện gần như cùng lúc (06/2026):

1. **Karpathy — "LLM wiki" pattern.** Thay vì RAG retrieve-lại-mỗi-lần, LLM **duy trì một artifact
   bền vững, cộng dồn**: đọc source một lần, trích tri thức, hợp nhất vào các trang, soát mâu thuẫn,
   giữ cross-reference. Luận điểm: *con người bỏ bê wiki vì bảo trì tốn công cấp số nhân; LLM thì
   "không chán, không quên update cross-reference, sờ được 15 file một lượt".* Ba động từ: **Ingest /
   Query / Lint**.

2. **Google — Open Knowledge Format (OKF v0.1) + Knowledge Catalog.** OKF **chuẩn hoá** pattern của
   Karpathy thành một **format** (không phải platform): một bundle = thư mục markdown, mỗi concept một
   file, bắt buộc đúng **một** field `type`, cross-link bằng markdown, có `index.md` (router) +
   `log.md` (lịch sử). Quan trọng: **OKF tách Storage (bundle) khỏi Serving (Catalog)** — Catalog mới
   là thứ làm *high-precision semantic search* trả đúng lát context cho agent theo từng prompt. Đây
   chính là bản nâng cấp so với LLM-wiki: *bạn không nạp hết, bạn search rút JIT.*

3. **Claude Code — cơ chế memory native.** `auto memory` (`MEMORY.md` index + topic files đọc
   on-demand) đã *gần như* là pattern OKF chạy native. Nhưng nó per-repo, không có tầng global, không
   search ngữ nghĩa, không portable, và không enforce chống-stale.

**Mảnh ghép còn thiếu** (lý do project tồn tại): chưa ai ghép cả ba thành một hệ **native + bền +
global + có kỷ luật write + có chính sách trigger** cho coding agent. Prior art mỗi cái làm một nửa
(xem bảng dưới).

---

## Dựa trên những gì (based on / standing on shoulders)

| Lấy gì | Từ đâu | Vì sao |
|---|---|---|
| **Format lưu trữ** | OKF v0.1 spec (giữ nguyên, conformant) | Portable: bundle vẫn đọc được bởi okf-skills, push được lên Google Catalog qua `mdcode` |
| **Thiết kế lõi ĐỌC** (ý tưởng, không phải code) | đọc [`rodcar/okf-atlas-mcp`](https://github.com/rodcar/okf-atlas-mcp) để hiểu | Học cách họ làm parser → concept graph → lexical search → tool `get_neighbors`/`get_backlinks`. **Ta tự viết lại từ đầu, không fork** |
| **Conformance §9** | tự viết theo SPEC; tham khảo [`okf-skills`](https://github.com/scaccogatto/okf-skills) `okf_validate.py` & [`W4G1/okf`](https://github.com/W4G1/okf) | Đọc để hiểu checks deterministic, **tự implement** làm write-time guard |
| **Quy ước concept types + visualizer** | tham khảo okf-skills (`decisions/`, `services/`); viz dựng bằng Cytoscape (library) | Quy ước đặt tên thì học theo; viz tự dựng |
| **Chính sách trigger** | tổng hợp: protocol của Anthropic *memory tool* ("view memory before tasks", "record as you go") + động từ của Karpathy + **bài học thực chiến từ comment gist** (Eidetic: drift ngày-60; watsonrm: single-writer/append-only; LLM-Wiki-v3/Synto: **supersede không delete**; Motya-cobol: token-burn) | Đây là phần *mới*, phải tự thiết kế |

---

## Bài toán giải quyết

1. **Tri thức dự án chết theo context window** → cần một artifact bền, ngoài hội thoại.
2. **`CLAUDE.md` phình → giảm adherence + ăn context** (docs Claude Code nói thẳng: *"longer files
   consume more context and reduce adherence"*, *"loaded in full at launch"*). → đẩy phần lớn tri thức
   sang bundle **rút on-demand**, `CLAUDE.md` chỉ giữ con trỏ ngắn.
3. **`auto memory` không global / không search / không portable** → thêm tầng global + search +
   chuẩn OKF.
4. **Documentation rot — stale-but-confident làm agent TỆ ĐI** (bài học ngày-60) → enforce
   provenance + `timestamp` + supersede + lint drift.
5. **Bài toán chưa ai giải: KHI NÀO agent retrieve / write / update?** → chính sách trigger lai
   *deterministic (hooks) + model-judged (tool) + human gate* (chi tiết trong [`PLAN.md`](./PLAN.md)).

---

## Tác dụng (value)

- **Native JIT retrieval:** agent tự tra đúng lát cần, không gõ lệnh, không nạp full → tiết kiệm token,
  giảm ảo giác do context loãng.
- **Đồ thị tri thức tự bảo trì, có provenance:** mỗi concept có nguồn; đổi code → tự nhắc cập nhật;
  tri thức cũ bị **supersede chứ không xoá** (giữ audit).
- **2 tầng global + project** *(global = Phase-2, org-scale, read-only)*: kiến thức tái dùng xuyên dự
  án ở `~/.okf/` (clone của Global Store), riêng repo ở `./.okf/`, local **trỏ** tới global qua `extends`.
- **Portable, không lock-in:** bundle là OKF thuần → dùng được bởi tool/agent khác, hoặc nạp lên
  Google Knowledge Catalog.

---

## Bức tranh prior art (3 mảnh, chưa ai ghép)

| Dự án | Vai trò | Mạnh | Thiếu (= phần ta làm) |
|---|---|---|---|
| `okf-skills` | Producer/maintainer qua **skills + CLAUDE.md mềm** | Validate, templates, project bundle | Soft (adherence thấp), project-local, không MCP, không global, không search |
| `okf-atlas-mcp` | **Consumer qua MCP** | Read/search/**graph** sạch, multi-bundle | **Read-only**, stateless (in-memory), không trigger, không global-resolve, không anti-stale |
| `W4G1/okf` | Thư viện Rust | parse/validate/graph/index | Chỉ là lib, không serving/trigger |
| **→ project này** | **Hệ tích hợp native** | read (**tự viết**, học từ atlas) **+ write/trigger/durable/global** | đây là *whitespace* |

---

## Không phải cái gì (non-goals)

- **Không** thay thế code / git / test — bundle chỉ chứa tri thức *không suy ra được* từ repo.
- **Không** xoá tri thức tự động (no autonomous `drop`) — chỉ supersede; xoá cứng phải có người duyệt.
- **Không** vector DB ở quy mô nhỏ — lexical/FTS + graph là đủ; embeddings để dành về sau.
- **Không** copy code project khác — đọc okf-atlas-mcp để hiểu ý tưởng rồi **tự implement hết** (read core, validator đều tự viết).
- **Không** nhồi "operating manual" vào `CLAUDE.md` — policy nằm trong tool description + hooks.

---

## Trạng thái

**Design/plan stage.** Kế hoạch triển khai chi tiết, bộ tool MCP, bảng `hook → tool → guardrail`,
phân rã task theo phase và cách verify nằm trong [`PLAN.md`](./PLAN.md).

## Tham khảo

- [Karpathy — LLM wiki gist](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)
- [OKF — blog](https://cloud.google.com/blog/products/data-analytics/how-the-open-knowledge-format-can-improve-data-sharing) ·
  [Knowledge Catalog — blog](https://cloud.google.com/blog/products/data-analytics/introducing-the-google-cloud-knowledge-catalog) ·
  [OKF SPEC.md](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md)
- [Claude Code — memory](https://code.claude.com/docs/en/memory) ·
  [hooks](https://code.claude.com/docs/en/hooks) ·
  [Anthropic memory tool](https://platform.claude.com/docs/en/docs/agents-and-tools/tool-use/memory-tool)
- Prior art: [okf-skills](https://github.com/scaccogatto/okf-skills) ·
  [okf-atlas-mcp](https://github.com/rodcar/okf-atlas-mcp) ·
  [W4G1/okf](https://github.com/W4G1/okf)
