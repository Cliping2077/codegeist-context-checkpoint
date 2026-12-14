# 第二自然 / Codegeist 2026 — Context Checkpoint

**研发启动包 v0.1 · 2026-12-07 · 规划与参考实现，不是已部署的 Forge 应用**

目标：从 Jira 工作项交给人类或编码 Agent 时，创建可复核的上下文基线；在提交代码或继续执行前检查当前上下文是否变化，明确提示重新核对。以确定性证据替代模型对“上下文是否仍然有效”的猜测。

## 开始顺序
1. 读 `01_strategy.md`（赛事、竞品、决策及止损门）。
2. 读 `02_product_and_architecture.md`（唯一产品规格）。
3. 把整个文件夹交给 Antigravity，先执行 `PROMPT_ANTIGRAVITY.md` 的 Phase 0，账户、授权、付款等由人确认。
4. 将 `PROMPT_CODEX.md` 给 Codex，在独立分支实现及审查核心；`AGENTS.md` 是共同规程。不要同时修改同一文件。
5. `03_acceptance_and_demo.md` 是交付门槛与英文演示草案；`04_submission.md` 是英文提交草案与清单；`SOURCES.md` 为核查入口。

## 本地可执行参考实现（仅纯逻辑）
无需 npm install，使用 Node.js 22+：

```sh
node --test reference/checkpoint.test.mjs
```

`reference/checkpoint.mjs` 只演示指纹与判定，不调用 Jira、不提供 UI、不部署 Forge。不能当成参赛成品，也不能据此声称真实企业数据实验通过。

## 主赛道与截止日期
Apps for Software Teams；Best app with Atlassian MCP 为第一专项目标，Rovo Agent 为条件性扩展。北京时间 2026-12-23 04:00 截止；内部提交目标 12-21。只有用户确认实际选拔赛训练安排后才增加工作量。所有奖金不保证取得。

## 未确认事项
账户、Forge CLI、产品权限、Rovo/MCP 启用、生产分享链接、中国大陆领奖操作、收费设置均未实测；选题未经用户访谈或企业现场验证；没有确认全球唯一性，工作名尚未商标检索。先做低成本门槛验证。默认不增加订阅，不调用 Forge LLM，不提交真实企业或个人资料给外部模型。
