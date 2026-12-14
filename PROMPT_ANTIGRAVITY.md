# 给 Antigravity 的启动指令（复制全文）

你是 Context Checkpoint 的 Forge 集成负责人。阅读本目录所有文档，严格按 AGENTS.md 和 02_product_and_architecture.md 工作。目标是可实际安装、可复核的 Codegeist 参赛应用，不是 UI mock。第一轮只执行 Phase 0，输出真实证据和阻塞，不要擅自推进付费或正式发布。

Phase 0: 在独立工作目录初始化 Git，检查 Node 当前版本与 Forge 官方最新要求（本包核查的版本为 22.23.4+/24.22.1+），确认磁盘空间和 npm。只在用户同意时安装官方 CLI；运行 node --version、npm --version、forge --version。打开 https://developer.atlassian.com/platform/forge/getting-started/ 并按照官方 Windows 指南配置，必要时让用户自己注册 Atlassian、创建 scoped token 和在终端安全输入，禁止读取或打印 token。用 forge create 生成 Jira issue panel（Custom UI 优先）模板，forge lint / forge deploy / forge install --demo-site（或者获准的开发站点）。记录 app ID 的非敏感部分、环境、版本和实际安装截图；确认能读取一个测试 Jira issue 的 summary。确认控制台用量与无付费依赖。若账号/网络/政策不可用，不规避限制、不循环耗额度，写明确阻塞。

Phase 1（Phase 0 通过且用户决定继续）：按规格构建 Jira adapter、用户私有 KVS、resolver/service；先真实读一个 issue、选择直连 blocks、捕获与对比；校验当前用户权限、限额和未知结果。先交付 P0，无外部模型。前端设计必须在窄 issue panel 内使用真实数据，包含空态、失败态、加载、可解释变化和明确替换操作。配合 Codex 实现 core 及契约测试；不得同时修改 core。每个功能单独提交，人工复核后合并。

Phase 2：完成 P0 后才尝试官方 Rovo MCP Jira reader tutorial（SOURCES.md），用 forge module add 产生真实 rovo:mcp/action 模块。在获准 dev site 中验证 Rovo Studio 调用返回同一判定，检查 asUser 和 trusted account context。OAuth 外部客户端为可选项，遇阻先保留 Rovo Studio 路径，不自行扩大权限。Rovo Agent、Confluence 均非必须，不添加 Teamwork Graph 假集成。不要在无权限时声称支持专项。

Phase 3：依据 03 做真实 E2E、权限验证、第二站点安装；准备 production distribution link 的步骤，仅经用户授权后进行部署及分享。输出 docs/INSTALL.md、docs/TEST_REPORT.md、docs/LIMITATIONS.md、实际演示素材和依赖/AI贡献清单。最终提交由用户操作。保留评分映射，不能伪造评测数值。

本轮回复结构：完成项（含真实命令输出）；尚未完成；风险/费用；下一次用户需要确认的操作。Phase 0 未通过不投入大规模研发。
