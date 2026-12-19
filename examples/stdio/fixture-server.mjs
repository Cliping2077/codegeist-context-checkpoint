// Local stdio harness only. No Forge authentication or live data.
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {ListToolsRequestSchema,CallToolRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {createMultiplayerWorld} from '../../tests/fixture.mjs';
import assert from 'node:assert/strict';
const mode=process.argv[2];
assert.ok(['fresh','lost-access','drift','unavailable'].includes(mode));
const world=createMultiplayerWorld();
const who=id=>{world.setActor(id);return world.mcpCtx(id)};
const params={issueKey:'CHK-2',slot:'coding-agent'};
const capture=await world.mcp.captureContextCheckpoint(params,who('acct-alice'));
assert.equal(capture.status,'UNCHANGED');
const methods=new Map([['check-context-checkpoint','checkContextCheckpoint'],['get-handoff-receipt','getHandoffReceipt'],['verify-handoff-receipt','verifyHandoffReceipt']]);
const server=new Server({name:'local-checkpoint-fixture',version:'1.0.0'},{capabilities:{tools:{}}});
server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:[...methods.keys()].map(name=>{
 const properties={issueKey:{type:'string',const:params.issueKey},slot:{type:'string',const:params.slot}};
 if(name==='verify-handoff-receipt')properties.receiptMarkdown={type:'string'};
 return {name,inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}};
})}));
server.setRequestHandler(CallToolRequestSchema,async req=>{
 const {name,arguments:a}=req.params;
 assert.ok(methods.has(name));
 assert.equal(a.issueKey,params.issueKey);assert.equal(a.slot,params.slot);
 const verify=name==='verify-handoff-receipt';
 if(verify&&mode==='drift')world.confPages.get('4227350').version.number=4;
 if(verify&&mode==='unavailable')world.setRemoteLinkStatus(403);
 const actor=verify&&mode==='lost-access'?'acct-eve':'acct-bob';
 const result=await world.mcp[methods.get(name)](a,who(actor));
 return {content:[{type:'text',text:JSON.stringify(result)}]};
});
await server.connect(new StdioServerTransport());
