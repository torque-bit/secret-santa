import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { derangement, fileStore, makeServer } from '../server.mjs';

test('derangement has unique recipients and no self picks',()=>{
  for(let n=2;n<=40;n++)for(let j=0;j<10;j++){
    const ids=Array.from({length:n},(_,i)=>String(i));const picked=derangement(ids);
    assert.equal(new Set(picked).size,n);assert.ok(picked.every((p,i)=>p!==ids[i]));
  }
});
test('HTTP flow: exclusion, concurrent spins, privacy, retry, persistence',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'santa-'));const file=join(dir,'events.json');
  const server=makeServer(fileStore(file));server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  async function req(path,method='GET',key,data){const r=await fetch(origin+path,{method,headers:{...(key?{Authorization:`Bearer ${key}`} : {}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});return {status:r.status,body:await r.json()};}
  try{
    const page=await fetch(origin);assert.equal(page.status,200);assert.match(await page.text(),/gift draw/);
    assert.equal((await req('/api/events','POST',null,{title:'Invalid',names:['A','a']})).status,400);
    const created=await req('/api/events','POST',null,{title:'Christmas',names:['A','B','C','D','E','F']});assert.equal(created.status,201);
    const {eventId,hostToken,participants}=created.body;const path=`/api/events/${eventId}`;
    const player=async(p)=> (await req(path+'/player','GET',p.token)).body;
    const spin=async(p)=> (await req(path+'/spin','POST',p.token)).body;
    assert.equal((await req(path+'/host','GET',participants[0].token)).status,403);
    assert.equal((await req(path+'/player','GET',hostToken)).status,403);
    const before=await player(participants[0]);assert.equal(before.recipient,null);assert.equal(before.candidates.length,5);assert.ok(!before.candidates.some(p=>p.id===participants[0].id));
    const first=await spin(participants[0]);assert.ok(first.candidates.some(p=>p.id===first.recipient.id));assert.notEqual(first.recipient.id,participants[0].id);
    const secondView=await player(participants[1]);assert.ok(!secondView.candidates.some(p=>p.id===first.recipient.id));
    const rest=await Promise.all(participants.slice(1).map(spin));const all=[first,...rest];assert.equal(new Set(all.map(x=>x.recipient.id)).size,6);
    all.forEach((x,i)=>{assert.notEqual(x.recipient.id,participants[i].id);assert.ok(x.candidates.some(p=>p.id===x.recipient.id));});
    const retry=await spin(participants[0]);assert.equal(retry.alreadyRevealed,true);assert.deepEqual(retry.recipient,first.recipient);
    const host=(await req(path+'/host','GET',hostToken)).body;assert.ok(host.participants.every(p=>p.revealed));assert.ok(host.participants.every(p=>!('recipientId' in p)));
    const stored=await fileStore(file).get(eventId);assert.equal(stored.revision,6);assert.equal(stored.participants[0].recipientId,first.recipient.id);
  }finally{await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});}
});
