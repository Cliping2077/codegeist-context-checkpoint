# 睡醒后上云实测与冲奖指南 — v2.0 满配冲奖版 (`docs/WAKEUP_DEPLOY_GUIDE.md`)

已将最初的保守极简版全面升级为 **4 模块跨产品满配冲奖架构（v2.0）**，同时瞄准：
- **主赛道**：*Apps for Software Teams*（一等奖 \$15,000 / 二等奖 \$8,000 / 三等奖 \$5,000）
- **专项奖 1**：*Best App with Atlassian MCP*（\$1,500，`rovo:mcp` 完整 4 工具协议）
- **专项奖 2**：*Best Rovo Agents*（\$1,500，`rovo:agent` 原生 `Context Sentinel` 守卫 Agent）

---

## 第一步：睡醒先花 30 秒在浏览器体验 v2.0 双端工作台

直接双击打开：
`C:\Users\陈佳宏\.gemini\antigravity\scratch\codegeist-context-checkpoint\preview\local-demo.html`

这个离线工作台直接挂载了**真实的生产 React 组件**，你可以现场点按体验：
1. **Jira Issue Panel 四标签页驾驶舱**：多槽位（`default` / `coding-agent` / `pre-pr`）切换 → 捕获基线 → 点上方模拟按钮“改 ADF Acceptance Criteria 段落”、“重开阻塞任务 `CHK-2`”、“升级关联 Confluence 需求文档 `v12 → v13`” → 切到 **Topology Graph** 看动态变色的跨产品 SVG 拓扑图 → 切到 **Agent Handoff & PR Receipt** 一键生成带 SHA-256 默克尔树根（Merkle Root）的 PR 验证凭证！
2. **Jira Project Drift Radar 项目级漂移雷达大盘**：点击顶部切换到第二个视图，体验全项目并行扫描 KPI 大盘与一键导出冲刺就绪报告。
3. **可选：交给 GPT-6.3 做独立红队审计**：直接让它读项目里的 `docs/GPT63_AUDIT_BRIEF.md`，里面已经备好了完整架构映射、5 条安全红线核查项和一键复核命令。

---

## 第二步：5 条命令部署到你的免费 Atlassian 开发测试站点

1. **升级 Node 24 小版本并安装官方 Forge CLI**：
   ```powershell
   winget upgrade OpenJS.NodeJS.LTS
   # 重开一个 PowerShell 窗口：
   npm install -g @forge/cli
   forge --version
   ```
2. **申请免费 Jira + Confluence 云端开发站点**（自带双产品，0 费用）：
   - 打开 `https://go.atlassian.com/cloud-dev` 创建免费开发站点（如 `yourname-dev.atlassian.net`）。
   - 在 `https://id.atlassian.com/manage-profile/security/api-tokens` 创建 API Token，在终端执行 `forge login`（Token 直接粘贴进终端，不要发进聊天框）。
3. **注册、部署并安装应用**：
   ```powershell
   cd "C:\Users\陈佳宏\.gemini\antigravity\scratch\codegeist-context-checkpoint"

   forge register "Context Checkpoint"
   forge lint
   forge deploy -e development

   # 先安装到 Jira（必选）
   forge install --site <你的站点>.atlassian.net --product jira
   # 若同站点开通了 Confluence，再执行一行授权 Confluence 跨产品读取：
   forge install --site <你的站点>.atlassian.net --product confluence
   ```

---

## 第三步：拍 4 分钟王炸演示视频 & 提交 Devpost（截止：北京时间 12 月 23 日 04:00）

1. **4 分钟王炸视频逐镜头脚本**：已全部给你写好在 `docs/DEMO_VIDEO_SCRIPT.md`（从痛点开场 → 拓扑图与命名槽位 → Jira 段落 + 阻塞依赖 + Confluence 版本号三连漂移秒级定位 → Rovo Sentinel Agent / MCP 当场拦截过期提交并输出 PR 默克尔凭证 → 项目级雷达大盘横扫）。
2. **发布生产环境分享链接**：
   ```powershell
   forge deploy -e production
   ```
   在 `https://developer.atlassian.com/console/myapps/` → `Context Checkpoint` → **Distribution** 开启 **Sharing** 复制评委一键安装链接。
3. **复制 `docs/DEVPOST_SUBMISSION_READY.md` 提交到 `https://codegeist2026.devpost.com/`**！
