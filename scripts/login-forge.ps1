$OutputEncoding = [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$projRoot = Split-Path -Parent $PSScriptRoot
$portableNode = Join-Path $projRoot ".toolchain\node"
if (Test-Path $portableNode) {
  $env:PATH = "$portableNode;$env:APPDATA\npm;$env:PATH"
}
Clear-Host
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Codegeist 2026 — Context Checkpoint 账号登录助手" -ForegroundColor Cyan
Write-Host "  (所有凭据直接存入系统凭据管理器，绝不经过 AI 聊天框)" -ForegroundColor DarkCyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "[1/3] 即将为你打开 3 个官方页面（如已注册可直接跳到终端登录）：" -ForegroundColor Yellow
Write-Host "  1. 免费开通 Jira + Confluence 测试站点: https://go.atlassian.com/cloud-dev"
Write-Host "  2. 创建 Atlassian API Token (用于 CLI): https://id.atlassian.com/manage-profile/security/api-tokens"
Write-Host "  3. Devpost 报名 Codegeist 2026 比赛   : https://codegeist2026.devpost.com/"
Write-Host ""

$openChoice = Read-Host "需要现在自动在浏览器打开这 3 个页面吗？(直接回车=打开 / 输入 n=跳过)"
if ($openChoice -ne 'n' -and $openChoice -ne 'N') {
  Start-Process "https://go.atlassian.com/cloud-dev"
  Start-Process "https://id.atlassian.com/manage-profile/security/api-tokens"
  Start-Process "https://codegeist2026.devpost.com/"
  Write-Host "已在浏览器打开！请先：" -ForegroundColor Green
  Write-Host "  - 在页面 1 免费创建一个开发站点（记下你的域名，形如 xxx.atlassian.net）"
  Write-Host "  - 在页面 2 点击 [Create API token] 生成一个 Token 并复制（粘贴时终端不显示字符属于正常安全隐藏）"
  Write-Host ""
}

Write-Host "[2/3] 开始执行官方 forge login（按提示输入你的 Atlassian 邮箱，然后右键粘贴 API Token 回车）：" -ForegroundColor Yellow
Write-Host ""
forge login

Write-Host ""
Write-Host "[3/3] 校验登录状态：" -ForegroundColor Yellow
forge whoami
if ($LASTEXITCODE -eq 0) {
  Write-Host ""
  Write-Host "✅ 登录成功！现在回到 Antigravity 聊天框，把你的测试站点域名（如 xxx.atlassian.net）发给我，剩下的注册、部署、安装我全自动帮你搞定！" -ForegroundColor Green
} else {
  Write-Host ""
  Write-Host "⚠️ 登录似乎未完成，可重新双击 login-forge.cmd 再试一次。" -ForegroundColor Red
}
