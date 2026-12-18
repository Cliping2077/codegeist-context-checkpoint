import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const id=read('manifest.yml').match(/ari:cloud:ecosystem::app\/([a-f0-9-]{36})/)[1];
const endpoint='https://mcp.atlassian.com/forge/'+id;
test('All client surfaces use the app-specific Forge MCP endpoint',()=>{
  const paths=['README.md','docs/INSTALL.md','docs/index.html','examples/CLAUDE.md','examples/mcp-client-config.json','.cursor/rules/context-checkpoint.mdc','skills/context-checkpoint/SKILL.md','static/issue-panel/src/App.jsx'];
  for(const p of paths){
    const s=read(p);
    assert.ok(s.includes(endpoint),p);
    assert.ok(!s.includes('mcp.atlassian.com/v2/mcp'),p);
  }
  const config=JSON.parse(read('examples/mcp-client-config.json'));
  assert.deepEqual(config.mcpServers['context-checkpoint'],{type:'http',url:endpoint});
});
test('Quick-start and judge instructions cover per-install enablement and OAuth',()=>{
  const install=read('docs/INSTALL.md');
  assert.match(install,/prVerificationReceiptMarkdown/);
  assert.match(install,/receiptMarkdown/);
  const manifest=read('manifest.yml').replace(/\s+/g,' ');
  assert.ok(!manifest.includes('explicitly replaces a team-shared'));
  assert.ok(manifest.includes('Only personal drafts can be replaced'));
  assert.ok(manifest.includes('unsigned'));
  for(const p of ['docs/INSTALL.md','static/issue-panel/src/App.jsx','README.md','docs/index.html']){
    const s=read(p);
    for(const phrase of ['Connected apps','Tools','OAuth'])assert.ok(s.includes(phrase),p+' needs '+phrase);
  }
});
