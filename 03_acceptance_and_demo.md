# 03 验收、实验与演示

## 测试矩阵（均为计划，除 reference 测试外未执行）
|ID|输入/事件|预期|验证方式|
|---|---|---|---|
|T01|未创建检查点|NO_CHECKPOINT|UI+服务|
|T02|相同任务与依赖|UNCHANGED|纯逻辑+E2E|
|T03|验收条件写在 description，后来修改|REVIEW_REQUIRED, description|E2E|
|T04|依赖从 Done 到 Open|REVIEW_REQUIRED, dependency status|E2E|
|T05|新可见依赖加入|REVIEW_REQUIRED, dependency set|E2E|
|T06|旧依赖解除且仍可授权读取|REVIEW_REQUIRED|服务+E2E|
|T07|依赖权限被撤回或 403/404|CANNOT_VERIFY，无泄漏|双账号 E2E|
|T08|锚点无权限|拒绝访问/不可验证|双账号 E2E|
|T09|更新 assignee/labels/updated|UNCHANGED|纯逻辑+E2E|
|T10|链接返回顺序变化、重复 ID|UNCHANGED|纯逻辑|
|T11|429/超时、超范围、缺失字段|CANNOT_VERIFY|服务模拟 + 可行的实际复核|
|T12|读过程中 anchor 修改|CANNOT_VERIFY|服务模拟|
|T13|用户B伪造A的accountId/快照ID|无权读取/替换/删除|双账号 E2E|
|T14|删除、替换、过期|状态准确；替换需确认|服务+E2E|
|T15|内容含 HTML/提示注入|作为文本显示；判定不受指令影响|服务+UI|
|T16|MCP同一用户检查|与UI共享同一判定，非模型臆测|Rovo Studio实际调用|
|T17|新站点安装、权限同意、配置|评委可独立运行|真实第二站点|
|T18|窄面板、慢网络、重复点击|无溢出，操作明确，不重叠写入|UI+真实环境|

所有 PASS 必须记录日期、版本、输入、预期、实际、证据路径、复核命令。截图与测试站点脱敏；不能复核时写 NOT RUN。至少 T01-T09、T13-T14、T17 核心真机/站点实测通过，T16 必须通过才申报 MCP 奖；不能验证权限安全或评委安装则不提交。参考代码的测试不替代以上任意实际环境验收。

## 价值验证
构造至少 24 个事先标注的合成任务变化场景（目标：8 未变化/非范围变化，8 范围内变化，8 无法验证），用脚本和手工复核预先冻结 expected labels，禁止用同一待测函数生成真值。以仅交接时的任务快照、未主动复查作为 baseline（定义为始终未报警的简化对照，不代表 Rovo 实际准确率）；比较是否提示重新核对的 precision/recall、unknown 处理、误报及漏报。另可增加仅基于 updated 时间的基线，明确依赖任务和权限数据不可得时的局限。只报告合成范围结果，按场景列出失败，不推断真实开发效率或 Agent 成功率。可选在同一小测试仓库演示一次 stale task，但不是必须。若缺少实际用户验证，明确场景证据为产品文档和合成复现。

## 4分20秒演示脚本（英文草案，仅在对应功能实测后使用）
00:00–00:35 — Problem. “Coding agents can start with excellent context. But that context can change while the agent is working.” 展示 Jira 中一个真实测试任务及阻塞依赖，说明合成案例。
00:35–01:20 — Capture. Open the issue panel. Capture the checkpoint. Show the covered fields and time. Recheck the unchanged state. 不展示凭据。
01:20–02:15 — Change. Edit the description and reopen a linked dependency in Jira. Return to the panel and re-check. Show the changed fields and current sources. 演示真实操作，而非剪辑模拟。
02:15–02:55 — Agent. If MCP verified, show the same account invoking check_context_checkpoint in Rovo Studio. Explain that a deterministic tool returns the state, not a model guess. If MCP unavailable, omit and demonstrate second distinct Jira task instead.
02:55–03:35 — Trust. Demonstrate a controlled unavailable-source case and explain why it never reports unchanged. No inaccessible details. Explain user permissions and fingerprint limitations.
03:35–04:20 — Impact and close. Show actual test report / installation steps. “Context Checkpoint helps people and agents decide when to re-check their plans. It does not guarantee that code is correct.” Clearly distinguish planned enhancements from live functionality.

## 提交节奏（北京时间）
12-07~09: G0/G1、直接竞品复核；12-10~14: P0；12-15~17: 权限/E2E、P1；12-18~19: 发布安装验证；12-20~21: 英文说明/视频、提交；12-22: 缓冲；12-23 04:00 截止。所有节点按选拔赛训练计划削减，优先提交小而完整的 P0 而不是不稳定的大项目。保留审查期间可用版本和安装链接，不随意修改已提交成果。
