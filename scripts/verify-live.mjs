// Public read-only verification. No credentials, signing or transaction submission.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createClient} from 'genlayer-js';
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
for(const entry of config.transactions){const tx=final(await client.waitForTransactionReceipt({hash:entry.hash,waitUntil:'finalized',fullTransaction:true,retries:3,interval:10000}));if(entry.method!=='deploy')assert.equal(tx.to_address.toLowerCase(),config.address.toLowerCase());proof.transactions.push({method:entry.method,hash:entry.hash,status:tx.statusName,execution:tx.txExecutionResultName,from:tx.from_address});}
if(config.proposal_id){proof.proposal=JSON.parse(await read('get_proposal',[config.proposal_id]));assert.equal(proof.proposal.id,'mrp_'+sha(canonical(proof.proposal.config)));assert.equal(proof.proposal.configuration_hash,sha(canonical(proof.proposal.config)));}
if(config.audit_id){proof.audit=JSON.parse(await read('get_audit',[config.audit_id]));assert.equal(config.audit_id,'mra_'+sha(canonical(proof.audit)));assert.equal(proof.audit.configuration_hash,proof.proposal.configuration_hash);for(const s of proof.audit.result.sources){assert.equal(s.state,'verified');assert.equal(s.observed_sha256,sha(s.body));assert.equal(s.expected_sha256,s.observed_sha256);}}
if(config.lock_id){proof.lock=JSON.parse(await read('get_lock',[config.lock_id]));assert.equal(config.lock_id,'mrl_'+sha(canonical(proof.lock)));assert.equal(proof.lock.audit_hash,sha(canonical(proof.audit)));assert.equal(proof.proposal.state,'frozen');assert.equal(await read('get_frozen_policy',[proof.proposal.config.issuer,proof.proposal.config.market_ref]),config.lock_id);assert.deepEqual([...proof.lock.approvals].sort(),[proof.proposal.config.issuer,proof.proposal.config.resolver].sort());}
await writeFile(new URL('deployments/live-proof.json',root),JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(proof,null,2));
