// Public read-only verification. No credentials, signing or transaction submission.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createClient,abi} from 'genlayer-js';
import {studionet} from 'genlayer-js/chains';
const root=new URL('../',import.meta.url),client=createClient({chain:studionet});
const config=JSON.parse(await readFile(new URL('deployments/deployment.json',root),'utf8'));
const norm=s=>s.replace(/\r\n/g,'\n').trimEnd(),sha=s=>createHash('sha256').update(s).digest('hex');
function canonical(v){if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));}
function final(r){assert.equal(r.statusName,'FINALIZED');assert.equal(r.lifecycle?.state,'finalized');assert.equal(r.lifecycle?.outcome,'accepted');assert.equal(r.txExecutionResultName,'FINISHED_WITH_RETURN');return r;}
const source=norm(await readFile(new URL('contracts/market_rule_receipt.py',root),'utf8'));
assert.equal(norm(await client.getContractCode(config.address)),source);
const read=(functionName,args=[])=>client.readContract({address:config.address,functionName,args,transactionHashVariant:'latest-final'});
assert.equal(await read('get_version'),'marketrule.v1');
const proof={checked_at:new Date().toISOString(),chain_id:61999,address:config.address,source_sha256:sha(source),source_matched:true,transactions:[],scope:'Controlled fictional prelaunch policy. No wagering, transfers or external market integration.'};
for(const entry of config.transactions){
 const tx=final(await client.waitForTransactionReceipt({hash:entry.hash,waitUntil:'finalized',fullTransaction:true,retries:3,interval:10000}));
 assert.equal(BigInt(tx.fees.userValue),0n);
 const leader=tx.consensus_data.leader_receipt.find(r=>r.mode==='leader'&&r.node_config.address.toLowerCase()===tx.last_leader.toLowerCase());assert.equal(leader.execution_result,'SUCCESS');
 let args=[];
 if(entry.method!=='deploy'){
  assert.equal(tx.to_address.toLowerCase(),config.address.toLowerCase());
  const call=abi.calldata.decode(Uint8Array.from(tx.data.calldata.raw));assert.equal(call.get(''),entry.method);args=call.get('args');
  if(entry.method!=='propose_policy')assert.equal(args[0],config.proposal_id);
  if(['approve_policy','freeze_policy'].includes(entry.method))assert.equal(args[1],config.audit_id);
 }
 proof.transactions.push({method:entry.method,hash:entry.hash,status:tx.statusName,execution:tx.txExecutionResultName,from:tx.from_address,args,user_value_wei:'0'});
 await new Promise(r=>setTimeout(r,3500));
}
if(config.proposal_id){proof.proposal=JSON.parse(await read('get_proposal',[config.proposal_id]));assert.equal(proof.proposal.id,'mrp_'+sha(canonical(proof.proposal.config)));assert.equal(proof.proposal.configuration_hash,sha(canonical(proof.proposal.config)));}
if(config.audit_id){proof.audit=JSON.parse(await read('get_audit',[config.audit_id]));assert.equal(config.audit_id,'mra_'+sha(canonical(proof.audit)));assert.equal(proof.audit.configuration_hash,proof.proposal.configuration_hash);for(const s of proof.audit.result.sources){assert.equal(s.state,'verified');assert.equal(s.observed_sha256,sha(s.body));assert.equal(s.expected_sha256,s.observed_sha256);}}
if(config.lock_id){proof.lock=JSON.parse(await read('get_lock',[config.lock_id]));assert.equal(config.lock_id,'mrl_'+sha(canonical(proof.lock)));assert.equal(proof.lock.audit_hash,sha(canonical(proof.audit)));assert.equal(proof.proposal.state,'frozen');assert.equal(await read('get_frozen_policy',[proof.proposal.config.issuer,proof.proposal.config.market_ref]),config.lock_id);assert.deepEqual([...proof.lock.approvals].sort(),[proof.proposal.config.issuer,proof.proposal.config.resolver].sort());}
if(config.lock_id){
 const p=proof.proposal.config,creates=proof.transactions.filter(t=>t.method==='propose_policy'),approvals=proof.transactions.filter(t=>t.method==='approve_policy');
 assert.equal(creates.length,1);assert.equal(creates[0].from.toLowerCase(),p.issuer);
 const submitted=JSON.parse(creates[0].args[0]);for(const [key,value] of Object.entries(submitted))assert.equal(canonical(key==='resolver'?value.toLowerCase():value),canonical(p[key]));
 assert.equal(creates[0].args[1],p.nonce);assert.equal(creates[0].args[2],'-');
 assert.deepEqual(approvals.map(t=>t.from.toLowerCase()).sort(),[p.issuer,p.resolver].sort());
 assert.equal(proof.audit.result.readiness,'ready');assert.equal(proof.lock.configuration_hash,proof.proposal.configuration_hash);
 assert(proof.lock.frozen_at<proof.audit.valid_until);assert(proof.lock.frozen_at<p.opens_at);
}
await writeFile(new URL('deployments/live-proof.json',root),JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(proof,null,2));
