import test from 'node:test';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {fileURLToPath} from 'node:url';
const fixture=fileURLToPath(new URL('fixture-server.mjs',import.meta.url));
for(const [mode,expected] of Object.entries({'fresh':'LIVE_BASELINE_MATCHED','drift':'STALE_AGAINST_LIVE_GRAPH','lost-access':'CANNOT_VERIFY_LIVE_GRAPH','unavailable':'CANNOT_VERIFY_LIVE_GRAPH'})){
 test('Local MCP stdio with simulated accounts / '+mode+' / '+expected,async()=>{
  const c=new Client({name:'local-receipt-client',version:'1.0.0'});
  try{
   await c.connect(new StdioClientTransport({command:process.execPath,args:[fixture,mode]}));
   const args={issueKey:'CHK-2',slot:'coding-agent'};
   const calls=['check-context-checkpoint','get-handoff-receipt','verify-handoff-receipt'];
   assert.deepEqual((await c.listTools()).tools.map(x=>x.name),calls);
   const read=async (i,extra={})=>{
     const r=await c.callTool({name:calls[i],arguments:{...args,...extra}});
     assert.ok(!r.isError);return JSON.parse(r.content[0].text);
   };
   const check=await read(0);
   assert.equal(check.status,'UNCHANGED');assert.equal(check.workflowGateVerdict,'NOT_EVALUATED');
   const receiptMarkdown=(await read(1)).prVerificationReceiptMarkdown;
   assert.ok(receiptMarkdown);
   const verify=await read(2,{receiptMarkdown});
   assert.equal(verify.verdict,expected);
   assert.equal(verify.verified,mode==='fresh');
  }finally{await c.close()}
 });
}
