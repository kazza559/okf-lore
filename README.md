# okf-lore

> **okf-lore** — *"project lore": kho tri thức tích luỹ của dự án.* Một **tầng serving cục bộ, native**
> giúp Claude Code có **đồ thị tri thức tự bảo trì** về dự án của bạn — theo chuẩn
> **Open Knowledge Format (OKF)** — expose qua **MCP** để agent **tự đọc và ghi**, không cần gõ lệnh,
> không phình context.

---

## okf-lore là gì

Claude Code quên sạch sau mỗi context window. Hai cách giữ tri thức hiện có đều giới hạn: `CLAUDE.md`
**luôn nạp full** (dài → ăn context, giảm tuân thủ), còn `auto memory` thì **per-repo, không search,
không portable**. Tài liệu thì stale-but-confident khiến agent **tệ đi** theo thời gian.

okf-lore lưu tri thức dưới dạng **OKF bundle** (markdown + YAML frontmatter, git-backed, portable) và
phục vụ nó qua một **MCP server** mà Claude Code **tự gọi trong vòng lặp làm việc**: đọc đúng lát cần
(JIT), ghi lại khi có tri thức bền, và **được enforce kỷ luật** (provenance bắt buộc, supersede thay vì
xoá, chống stale). Phần cốt lõi không phải format hay CRUD, mà là **chính sách "khi nào" trigger** —
được hiện thực bằng hooks.

---

## Khái niệm cốt lõi

Đọc phần này để hiểu thứ mình đang dùng; cài đặt thì để agent lo (mục dưới).

- **Bundle `./.okf/`** — một thư mục markdown. Mỗi **concept** là một file `.md` với YAML frontmatter;
  bắt buộc đúng một field `type` (vd `Architecture Decision`, `Service`, `Playbook`). `index.md` là
  router, `log.md` là lịch sử. Concept liên kết nhau bằng link markdown → tạo thành **đồ thị**.
- **Playbook** — concept `type: Playbook` ghi một **quy trình lặp lại** dưới dạng agent **thực thi
  được** ("how we do X": viết proposal theo giọng của bạn, checklist release/impact). Agent được
  steer tra Playbook **trước** khi bắt tay một task nhiều bước thay vì bịa lại quy trình.
- **Provenance bắt buộc** — mỗi lần `okf_write` phải dẫn nguồn (file:line, PR, URL, hoặc quyết định).
  Không có nguồn → bị từ chối ghi.
- **Supersede, không xoá** — tri thức cũ/đảo quyết định bị đánh `status: superseded` và trỏ sang bản
  mới, **giữ lịch sử** thay vì biến mất.
- **Chống stale** — `okf_lint` so `timestamp` của concept với commit của file `resource` nó mô tả để
  phát hiện tài liệu lỗi thời. Với `resource` là **URL ngoài** (không có git history), check theo cửa
  sổ thời gian — `last_verified`/`freshness_days` (mặc định 90 ngày) → `stale-external`. Cộng orphan /
  broken-link.
- **Hai tầng (Knowledge Mesh)** — project `./.okf/` (đọc/ghi) + global `~/.okf/` (**read-only**, chia
  sẻ xuyên repo). Concept project có thể `extends: global://…` để kế thừa chuẩn chung (`extends` **chỉ**
  dùng cho kế thừa global — quan hệ project→project dùng link markdown thường); global chỉ sửa qua đề
  xuất (`okf_propose_global`), không ghi trực tiếp.
- **Trigger native** — agent tự dùng nhờ 4 hook: `SessionStart` bơm router, `PostToolUse` nhắc cập
  nhật khi file được mô tả bị sửa, `Stop` nhắc capture cuối session (**kể cả phiên chỉ-research, không
  sửa code**), `PreCompact` nhắc capture **trước khi context bị nén** (kẻo mất chi tiết). Nhắc theo kiểu
  **agent draft → bạn duyệt**, không ghi thầm. Muốn checkpoint giữa phiên: gõ slash command
  `/okf-capture`.

### Bộ công cụ MCP

| Tool | Làm gì |
|---|---|
| `okf_get_index` | Mục lục concept (router). Gọi đầu tiên để biết có tri thức gì. |
| `okf_list_concepts` | Liệt kê, lọc theo `type`/`tag`/`scope`. |
| `okf_search_concepts` | Tìm lexical trên cả project + global, trả snippet. |
| `okf_get_concept` | Đọc 1 concept (frontmatter, body, links, backlinks); resolve `extends` lazy. |
| `okf_get_neighbors` | Traverse đồ thị từ một concept (≤ 3 bước). |
| `okf_get_backlinks` | Ai trỏ tới concept này. |
| `okf_validate` | Kiểm conformance OKF §9 + broken link. |
| `okf_write` | Tạo/cập nhật concept (validate-on-write, provenance bắt buộc; trả gợi ý concept liên quan để link). |
| `okf_deprecate` | Supersede một concept (không xoá). |
| `okf_lint` | Hàng đợi review: stale (file local + URL ngoài) / orphan / broken-link / cross-store. |
| `okf_propose_global` | Đề xuất sửa global store (read-only) cho người duyệt. |

---

## Cài đặt

> **Hướng dẫn cho agent.** Nếu bạn là một coding agent được giao *"đọc README và cài đặt"*, chạy tuần
> tự các bước dưới. Mọi lệnh chạy ở **gốc repo này**. Bước 1–4 là bắt buộc; bước 5–6 tuỳ chọn.

**Bước 0 — Kiểm tra môi trường.** Cần Node.js ≥ 18:

```bash
node --version
```

**Bước 1 — Cài dependencies & build:**

```bash
npm install
npm run build      # biên dịch TypeScript → dist/index.js (entry của MCP server)
```

**Bước 2 — Xác minh:** lệnh sau phải in `30/30 passed`:

```bash
npm run test:mesh
```

**Bước 3 — Đăng ký hooks + bật MCP server.** Clone **không kèm** `.claude/` (bị gitignore), nên hãy
**tạo file `.claude/settings.json`** trong repo với đúng nội dung sau (nó vừa bật server `okf-lore` từ
`.mcp.json` có sẵn, vừa đăng ký 4 hook):

```json
{
  "enabledMcpjsonServers": ["okf-lore"],
  "hooks": {
    "SessionStart": [
      { "hooks": [{ "type": "command", "command": "node \"${CLAUDE_PROJECT_DIR}/hooks/session-start.mjs\"", "timeout": 10 }] }
    ],
    "PostToolUse": [
      { "matcher": "Edit|Write|MultiEdit", "hooks": [{ "type": "command", "command": "node \"${CLAUDE_PROJECT_DIR}/hooks/post-tool-use.mjs\"", "timeout": 10 }] }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "node \"${CLAUDE_PROJECT_DIR}/hooks/stop.mjs\"", "timeout": 10 }] }
    ],
    "PreCompact": [
      { "hooks": [{ "type": "command", "command": "node \"${CLAUDE_PROJECT_DIR}/hooks/precompact.mjs\"", "timeout": 10 }] }
    ]
  }
}
```

**Bước 3b (tuỳ chọn) — Slash command capture.** Tạo `.claude/commands/okf-capture.md` (xem file mẫu
trong repo) để gõ `/okf-capture` checkpoint research giữa phiên. `.claude/commands/` bị gitignore nên
phải tạo thủ công như `settings.json`.

**Bước 4 — Áp dụng:** bảo user **mở lại session Claude Code** (hooks + MCP chỉ nạp lúc khởi động
session). Kiểm bằng `/mcp` → phải thấy `okf-lore` với 11 tool. Xong — server đọc bundle `.okf/` của
repo đang mở, agent dùng được ngay.

**Bước 5 (tuỳ chọn) — Cho repo khác dùng chung bản cài này.** `package.json` khai báo `bin: okf-lore`:

```bash
npm link    # tạo lệnh `okf-lore` toàn hệ thống
```

Trong repo đích, tạo `.mcp.json`:

```json
{ "mcpServers": { "okf-lore": { "command": "okf-lore" } } }
```

Rồi tạo `.claude/settings.json` y như Bước 3 nhưng thay `${CLAUDE_PROJECT_DIR}/hooks/...` bằng **đường
dẫn tuyệt đối** tới `hooks/*.mjs` của bản cài okf-lore này. Server tự đọc `.okf/` của repo đích; nếu
repo chưa có bundle, tạo `mkdir .okf` rồi để agent gọi `okf_write` sinh concept đầu tiên.

**Bước 6 (tuỳ chọn) — Bật tầng global.** Tạo `~/.okf/` (một OKF bundle read-only) để chia sẻ tri thức
xuyên repo; trỏ tới đường dẫn khác bằng biến môi trường `OKF_GLOBAL_DIR`. Không có thư mục này → server
tự chạy project-only.

### Biến môi trường (đều tuỳ chọn)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `OKF_BUNDLE_DIR` | `<cwd>/.okf` | Bundle project (đọc/ghi). |
| `OKF_GLOBAL_DIR` | `~/.okf` | Bundle global, read-only. |

Set qua khối `"env"` trong `.mcp.json`, vd: `"okf-lore": { "command": "okf-lore", "env": { "OKF_GLOBAL_DIR": "/abs/path/global/.okf" } }`.

---

## Dùng hằng ngày

Đây là tầng **native** — agent tự gọi tool, bạn hầu như không phải làm gì:

- **Mỗi session:** router (mục lục concept) được bơm vào context → agent biết tri thức gì đang có.
- **Trước khi đụng vùng đã document / làm task lặp lại:** agent tự `okf_search_concepts` →
  `okf_get_concept`; nếu có `Playbook` khớp thì đi theo quy trình đó. Bạn cũng có thể chủ động: *"tra
  okf-lore xem service auth đã được mô tả chưa"*.
- **Sau thay đổi bền:** `PostToolUse` nhắc cập nhật concept khi file liên quan bị sửa; cuối session
  `Stop` nhắc `okf_write` nếu có tri thức mới chưa ghi. `okf_write` còn trả **gợi ý concept liên quan**
  để bạn link, giữ đồ thị không rời rạc.
- **Bảo trì:** `okf_lint` (stale local + `stale-external`/orphan/broken-link/cross-store),
  `okf_deprecate` (supersede thay vì xoá).

---

## Tham khảo

- [Karpathy — LLM wiki gist](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) — ý tưởng artifact tri thức cộng dồn.
- [OKF SPEC.md](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md) — chuẩn format bundle.
- [Claude Code — memory](https://code.claude.com/docs/en/memory) · [hooks](https://code.claude.com/docs/en/hooks)
