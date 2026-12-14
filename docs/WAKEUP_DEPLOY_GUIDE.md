# 睡醒后 15 分钟上云部署与提交指南 (`docs/WAKEUP_DEPLOY_GUIDE.md`)

所有本地研发工作（核心引擎、权限安全服务、Jira Issue Panel 前端构建、只读 `rovo:mcp` 模块、官方 `@forge/manifest` 完整静态校验、38 项自动化测试、24 场景合成基准评测、全套英文文档与 Devpost 提交文案）**已在昨晚全部完成并验证通过**。

由于遵守安全红线（绝不代注册账号、绝不触碰或伪造你的个人 API Token），只剩最后一步**由你本人账号授权上云 + 录屏提交**。

---

## 第一步：本地 10 秒看效果（无需联网登录）

直接用浏览器双击打开：
`C:\Users\陈佳宏\.gemini\antigravity\scratch\codegeist-context-checkpoint\preview\local-demo.html`
你可以一键切换 Jira 明/暗主题，模拟“捕获检查点 → PM 改需求描述 → 阻塞依赖重新打开 → 撤销依赖权限触发安全阻断 → 查看 `rovo:mcp` 工具 JSON 输出”。

---

## 第二步：准备免费测试站点与 Forge CLI 登录（约 5 分钟）

1. **升级 Node 到最新 24 LTS 小版本 + 全局安装官方 Forge CLI**（在 PowerShell 运行）：
   > 说明：当前电脑为 `Node v24.18.0`，而 `@forge/cli@16.1.0` 要求 `^24.22.1` 或 `^22.23.4`。先升一下小版本最稳：
   ```powershell
   winget upgrade OpenJS.NodeJS.LTS
   # 重新打开一个 PowerShell 窗口后执行：
   npm install -g @forge/cli
   forge --version
   ```
2. **申请免费 Jira Cloud 开发测试站点**（如果还没有）：
   - 打开 `https://go.atlassian.com/cloud-dev` 登录你的 Atlassian 账号，免费创建一个开发站点（如 `yourname-dev.atlassian.net`，自带 Jira，0 费用）。
3. **创建 Atlassian API Token 并在终端登录**：
   - 打开 `https://id.atlassian.com/manage-profile/security/api-tokens` 创建 API Token。
   - 在终端执行（Token 直接粘贴进终端，不要发给任何 AI）：
     ```powershell
     forge login
     ```

---

## 第三步：注册、部署并安装到你的 Jira 测试站点（约 3 分钟）

```powershell
cd "C:\Users\陈佳宏\.gemini\antigravity\scratch\codegeist-context-checkpoint"

# 1. 在你的账号下注册此 Forge 应用（会自动把 manifest.yml 里的占位 UUID 替换成真实 App ARI）
forge register "Context Checkpoint"

# 2. 再次校验并部署到开发环境
forge lint
forge deploy -e development

# 3. 安装到你的免费测试站点
forge install --site <你的站点名>.atlassian.net --product jira
```

安装成功后：
1. 打开你的 Jira 站点，新建两个测试任务 `CHK-1` 和 `CHK-2`，给 `CHK-1` 添加 `is blocked by CHK-2` 链接。
2. 在 `CHK-1` 页面打开 **Context Checkpoint** 面板，实测 `Capture checkpoint` → 改描述/改 `CHK-2` 状态 → `Re-check`（触发 `Review required`）。
3. 如果你的测试站点开通了 **Rovo Studio**，在 Rovo Studio 里测试调用 `Context Checkpoint MCP` 的 `check-context-checkpoint` 工具（输入 `CHK-1`）。
   - **若测试站点未开通 Rovo Studio**：只需删掉 `manifest.yml` 中的 `rovo:mcp` 与 `action` 两段，只交主赛道 `Apps for Software Teams` 即可，主面板完全独立可用！

---

## 第四步：生成评委安装链接 & 录视频提交（截止：北京时间 12 月 23 日 04:00）

1. **部署生产环境并开启评委安装分享链接**：
   ```powershell
   forge deploy -e production
   ```
   然后打开 `https://developer.atlassian.com/console/myapps/` → 点进 `Context Checkpoint` → **Distribution** → 开启 **Sharing** → 复制生成的安装链接（最好用第二个免费测试站点试装一次确认无误）。
2. **录制 4 分钟演示视频并上传公开 YouTube**：
   - 分镜与英文台词已全部写在 `03_acceptance_and_demo.md` 第 30–37 行，按步骤实机录屏即可（小于 5 分钟，设为 Public 或 Unlisted 公开可访问，确认官方要求为 Public YouTube）。
3. **填写 Devpost 提交表单（`https://codegeist2026.devpost.com/`）**：
   - 全套英文填写内容已在 `docs/DEVPOST_SUBMISSION_READY.md` 写好，把里面的 `[FILL AFTER LIVE DEPLOY]` 替换成你的真实安装链接、实测结果摘要和 YouTube 链接，在 **12 月 22 日 12:00 PST（北京时间 12 月 23 日凌晨 04:00）** 前点击正式 **Submit**（注意保存草稿不算提交！）。
