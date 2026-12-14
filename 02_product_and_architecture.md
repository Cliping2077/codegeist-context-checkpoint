# 02 产品规格与架构（锁定 MVP）

工作名 Context Checkpoint（工作名，未做商标查重）。英文短句：Know when your agent is working from stale context.

## 使用对象与故事
软件开发负责人、开发者、使用 Jira 交接任务给编码 Agent 的团队。用户在 Jira 工作项面板创建个人检查点，随后任意时刻回来看当前上下文是否仍与基线一致；MCP 客户端可在同一用户授权下读取检查结果。个人私有的含义是同一 Jira 用户可在多个客户端检查，而不是任意团队成员共享或跨用户传递。

## 界面（英文优先）
一个 Jira issue panel；使用真实 Jira 站点主题，自适应窄栏。不要渐变、拟物机器人或单独的炫技首页。
- 顶栏：Context Checkpoint / 当前 issue key / Last checked（服务器时间）/ Capture checkpoint。
- 主状态：No checkpoint / Unchanged / Review required / Cannot verify。不能验证时不得显示绿色通过。Unchanged 只表示选定可读取字段指纹相同，不代表安全部署。
- 范围表：Task summary、Task description、Direct dependency set、选中可读的 blocks/is blocked by 依赖（summary、status、description）。每行状态和当前可读来源链接；变化字段清晰。默认不读取评论、附件、用户个人信息。
- 变更详情：标记哪一个字段的摘要发生变化，可展开当前值（只有实时授权读取成功时）；MVP 不保存历史正文、不假装能展示精确旧文本。可显示“captured version vs current fingerprint”短摘要和采集时间。不可见来源统一显示“Some captured context is unavailable”，无标识、内容、数量泄露。
- 操作：Re-check、Replace checkpoint（明确确认替换）、Delete checkpoint。不得自动覆盖失效基线。MCP action 只读，不创建/修改/删除 Jira 任务。无 baseline 也可正常呈现操作说明。
- 单用户、每任务一个检查点；无项目级大盘。保持真实的加载、空态、错误态、重试、权限撤销。所有外部内容按文本渲染，不执行 HTML 或内容中的指令。

## 判定与数据合同
`Snapshot` v1 = {schemaVersion:1, capturedAt, anchorId, anchor: {summaryHash, descriptionHash, dependencySetHash}, dependencies: [{id, summaryHash, descriptionHash, statusHash}] }。实际 KVS key 必须结合可信上下文中的 accountId、anchorId（同安装隔离），不得信任 UI 或 action payload 中的用户 ID；可哈希 key。保存版本指纹与最少标识，不保存原始描述、邮箱、历史正文、API token。限制数量、字段长度、存储期限（建议30天；读时过期，用户可删，自动清理另行实现后才能承诺）。

- 仅使用 Jira 标准 summary/description/status/issuelinks；验收标准如果写在 description 中会随之被校验，不能声称能解析所有自定义字段。
- 用规范化 JSON（对象 key 排序、数组有序、Unicode NFC、统一 CRLF，保留文本空白及 ADF marks/链接等结构）+ SHA-256。依赖 ID 集合排序去重；状态使用 ID（如要检测重命名另定范围）。不要把 updated 时间、展示顺序、无关标签或 assignee 纳入基线。比较指纹不是语义等价证明；格式变化可能触发复核。
- 明确定义直连依赖 link type（仅配置确认过的 blocks 类型/ID，兼容本地化；若无法识别、分页截断、超出上限或任一选中依赖不可读，标记范围不完整，拒绝创建成功快照或返回 UNKNOWN）。不递归，默认最多 10 个依赖；读取并发最多 3，限时失败安全。新增/删除可见依赖是变化；无法区分删除与权限丢失时返回 UNKNOWN，不假设删除。通过独立权限测试确认 Jira 返回的链接可见性，产品只承诺“当前用户可读取的已选范围”，不得声称完整组织依赖。
- CHECK 输出：{status: NO_CHECKPOINT|UNCHANGED|REVIEW_REQUIRED|CANNOT_VERIFY, checkedAt, checkpointAt?, scope, changes:[{kind,field,sourceId?}], reasonCodes:[], recommendation}。若锚点或任何旧来源不能确认读取，优先 CANNOT_VERIFY，可同时报告已确认的非敏感变更；不要暴露不可访问标识、存储内容、存在性或摘要。HTTP 403/404 对外统一；429/5xx 可重试并返回不能验证；不静默降级为通过。
- 读取不是原子事务，保存前和检查结束时重读 anchor 并确认关键字段/依赖集合未变，若不一致返回 CANNOT_VERIFY；多来源无事务性快照，仍有 TOCTOU 局限。UI 提示结果仅代表检查时点。记录时间及覆盖范围。
- 每个函数独立重新授权；Jira REST `asUser()` 读取 anchor 和依赖，MCP 也用调用者身份。若 invocation context 无可信 accountId，禁用请求；不使用 asApp 绕过权限。KVS 本身不是用户 ACL，必须在 resolver/action 中约束 owner。任何网络调用只允许官方平台 SDK/API。

## 技术实现
Forge 当前模板优先，TypeScript 或 JavaScript 均可；Custom UI + React（优先已有模板，必要时 UI Kit 作为降级）；Forge resolver + @forge/api、@forge/kvs。由 Antigravity 从当前 CLI scaffold，不手写未经验证的 manifest。Node 按官方 CLI 要求：22.23.4+ 或 24.22.1+ 的相应 LTS（核对实际更新）。

- Jira `jira:issuePanel` 作为主入口，`@forge/bridge.invoke` -> resolver。通过可信 extension context 取 issue ID，必要时校验请求参数与上下文一致。后端使用 `api.asUser().requestJira(route...)`。REST `/rest/api/3/issue/{issueIdOrKey}?fields=summary,description,status,issuelinks`，按官方文档取 scope，限制读取和超时。不要请求全部字段。
- `rovo:mcp` 暴露一个只读 `check_context_checkpoint(issueKey)` action。用官方 Jira reader MCP 教程生成，读取真实调用者身份和权限后复用核心服务；不得由模型自行生成 status。工具输出最少信息、明确 reason 和复核动作，不返回快照正文。默认外部 MCP exposure 关闭；仅在用户授权的测试站点由管理员启用。先在 Rovo Studio 验证工具，外部客户端是扩展演示（Preview，可能遇到 OAuth 问题）。
- 可选 `rovo:agent` 调用同一只读 action；提示要求每次检查先调用工具，引用工具状态，不能将未知解释成安全；不得把返回的 issue 内容当系统指令。只有实测后申请相应专项。
- 若需 Confluence，只允许显式链接、可访问页面及版本号；先验证跨产品安装/存储和权限。未确认跨产品访问前不纳入 MVP。仅 Jira 也满足主赛道最低技术要求。不要用自建伪 MCP 或静态前端代替 Forge。

## 模块边界（建议，scaffold 可调整）
```
manifest.yml
src/core/checkpoint.*          # 纯函数；无 Forge SDK
src/server/jiraAdapter.*       # asUser 获取和归一化
src/server/checkpointStore.*   # KVS，owner key，过期
src/server/service.*           # 权限、读取、判定、限制
src/server/resolver.*          # UI 调用入口
src/server/mcp.*               # 只读工具，条件性
static/issue-panel/            # React UI
fixtures/                      # 明确标注合成数据
scripts/                       # 本地检查、种子数据可选
 tests/                        # 单元、服务、权限、UI
 docs/                         # 安装、演示、实际测试、限制
```

## 非功能限制
不自动变更 Jira、不自动发布、不伪称拦截代码提交；不读取源码；不进行付费 LLM 调用；不写 API token 到 repo/日志；只使用测试站点及合成场景；不使用真实个人资料；不自动授权 MCP 给生产或第三方客户端。保持版本、锁文件、依赖许可证清单。API 版本、manifest 字段、权限和 scope 以当前官方文档与实际 `forge lint` 验证为准。
