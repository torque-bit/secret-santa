const $ = id => document.getElementById(id);
const app = $('app');
const params = new URLSearchParams(location.hash.slice(1));
const eventId = params.get('event');
const hostKey = params.get('host');
const playerKey = params.get('player');
const base = `${location.origin}${location.pathname}`;
const link = (id, kind, key) => `${base}#${new URLSearchParams({event:id,[kind]:key})}`;
function mount(name) { app.replaceChildren($(`${name}-template`).content.cloneNode(true)); }
function error(message='') { const el = $('error'); if(el) el.textContent=message; }
async function api(path, {method='GET', key, data}={}) {
  const headers={}; if(key) headers.Authorization=`Bearer ${key}`;
  if(data) headers['Content-Type']='application/json';
  const r=await fetch(path,{method,headers,body:data?JSON.stringify(data):undefined,cache:'no-store'});
  const result=await r.json(); if(!r.ok) throw Error(result.error || 'Request failed.'); return result;
}
function node(tag, cls, text) { const el=document.createElement(tag); if(cls)el.className=cls; if(text!==undefined)el.textContent=text; return el; }
async function copy(value, button) {
  try { await navigator.clipboard.writeText(value); }
  catch { const el=node('textarea'); el.value=value; document.body.append(el); el.select(); const ok=document.execCommand('copy'); el.remove(); if(!ok){window.prompt('Copy this private link:',value); return;} }
  const old=button.textContent; button.textContent='Copied!'; setTimeout(()=>button.textContent=old,1400);
}
function home() {
  mount('home'); const names=()=> $('names').value.split(/\r?\n/).map(n=>n.trim()).filter(Boolean);
  $('names').addEventListener('input',()=>{const n=names().length; $('count').textContent=`${n} ${n===1?'person':'people'}`;});
  $('create-form').addEventListener('submit',async e=>{
    e.preventDefault(); error(); const button=e.currentTarget.querySelector('button'); button.disabled=true;
    try {const d=await api('/api/events',{method:'POST',data:{title:$('title').value,names:names()}}); location.href=link(d.eventId,'host',d.hostToken);}
    catch(err){error(err.message);button.disabled=false;}
  });
}
async function host() {
  mount('host'); $('copy-host').addEventListener('click',e=>copy(link(eventId,'host',hostKey),e.currentTarget));
  async function load(){
    $('refresh').disabled=true;error();
    try {
      const d=await api(`/api/events/${eventId}/host`,{key:hostKey});
      $('event-title').textContent=d.title;
      const done=d.participants.filter(p=>p.revealed).length;
      $('progress-text').textContent=`${done} of ${d.participants.length} participants have revealed their recipient`;
      $('progress').max=d.participants.length;$('progress').value=done;
      $('guest-list').replaceChildren(...d.participants.map(p=>{
        const row=node('div','guest');const avatar=node('div','avatar',Array.from(p.name)[0].toUpperCase());
        const info=node('div','guest-info');info.append(node('strong','',p.name),node('small','',p.revealed?'✓ Revealed':'Not spun yet'));
        const actions=node('div','guest-actions');const b=node('button','secondary','Copy invite');b.addEventListener('click',()=>copy(link(eventId,'player',p.token),b));actions.append(b);
        row.append(avatar,info,actions);return row;
      }));
    }catch(err){error(err.message);}finally{$('refresh').disabled=false;}
  }
  $('refresh').addEventListener('click',load);await load();
}
const colors=['#235b48','#b83c47','#e6b45e','#3b7564','#a82e3c','#dcd9bd'];
const TAU=Math.PI*2;
let rotation=0;
function draw(items,rot=0){
  const c=$('wheel');if(!c)return;const ctx=c.getContext('2d');const w=c.width;const mid=w/2;const r=mid-10;
  ctx.clearRect(0,0,w,w);ctx.save();ctx.translate(mid,mid);
  const list=items.length?items:[{name:'Waiting…'}];const step=TAU/list.length;
  for(let i=0;i<list.length;i++){
    const start=-Math.PI/2+rot+i*step;const end=start+step;const center=start+step/2;
    ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,r,start,end);ctx.closePath();ctx.fillStyle=colors[i%colors.length];ctx.fill();ctx.strokeStyle='#fffdf8';ctx.lineWidth=2;ctx.stroke();
    ctx.save();ctx.rotate(center);ctx.fillStyle=[2,5].includes(i%colors.length)?'#193c32':'#fff';
    const font=Math.max(12,Math.min(26,Math.floor(step*r*.30)));ctx.font=`700 ${font}px system-ui`;
    ctx.textAlign='right';ctx.textBaseline='middle';let name=list[i].name;while(ctx.measureText(name).width>r-105 && name.length>2){name=name.replace(/…$/,'').slice(0,-1)+'…';}ctx.fillText(name,r-22,0);ctx.restore();
  }
  ctx.beginPath();ctx.arc(0,0,r,0,TAU);ctx.lineWidth=10;ctx.strokeStyle='#fffdf8';ctx.stroke();
  ctx.beginPath();ctx.arc(0,0,54,0,TAU);ctx.fillStyle='#fffdf8';ctx.fill();ctx.lineWidth=5;ctx.strokeStyle='#e6b45e';ctx.stroke();ctx.font='bold 44px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#b83c47';ctx.fillText('✦',0,1);ctx.restore();
}
function showCandidates(items){
  $('candidate-list').replaceChildren(...items.map(p=>{const chip=node('span','chip');chip.append(node('i'),document.createTextNode(p.name));return chip;}));draw(items,rotation);
}
function showResult(recipient,hideWheel){
  $('result').hidden=false;$('recipient').textContent=recipient.name;$('spin').disabled=true;$('spin').textContent='✓ Secret revealed';$('refresh').disabled=true;
  $('player-message').textContent='Your Christmas mission has been revealed.';$('wheel-note').textContent='Your result is locked and saved.';
  $('side').hidden=true;if(hideWheel)$('wheel-panel').hidden=true;
  $('result').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest'});
}
function animate(items,recipient){
  const i=items.findIndex(p=>p.id===recipient.id);if(i<0)return Promise.resolve();
  const step=TAU/items.length;const mod=x=>((x%TAU)+TAU)%TAU;const target=mod(-(i+.5)*step);
  const start=rotation;const end=start+TAU*6+mod(target-mod(start));
  const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:4200;
  return new Promise(resolve=>{let begin;function frame(now){begin??=now;const t=duration?Math.min((now-begin)/duration,1):1;rotation=start+(end-start)*(1-Math.pow(1-t,4));draw(items,rotation);if(t<1)requestAnimationFrame(frame);else resolve();}requestAnimationFrame(frame);});
}
async function player(){
  mount('player');rotation=0;let busy=false;
  $('spin').disabled=true;
  async function load(){
    if(busy)return;busy=true;$('refresh').disabled=true;$('spin').disabled=true;error();
    try{const d=await api(`/api/events/${eventId}/player`,{key:playerKey});$('event-title').textContent=d.title;$('player-name').textContent=d.name;
      if(d.recipient){showResult(d.recipient,true);return;}
      showCandidates(d.candidates);$('spin').disabled=!d.candidates.length;$('refresh').disabled=false;
    }catch(err){error(err.message);$('refresh').disabled=false;}finally{busy=false;}
  }
  $('refresh').addEventListener('click',load);
  $('spin').addEventListener('click',async()=>{
    if(busy)return;busy=true;error();$('spin').disabled=true;$('refresh').disabled=true;$('spin').textContent='Spinning…';
    try{const d=await api(`/api/events/${eventId}/spin`,{method:'POST',key:playerKey});if(!d.alreadyRevealed){showCandidates(d.candidates);await animate(d.candidates,d.recipient);}showResult(d.recipient,d.alreadyRevealed);}
    catch(err){error(err.message+' You can refresh or try again; your result cannot change.');$('spin').disabled=false;$('refresh').disabled=false;$('spin').textContent='✦ Spin the wheel';}finally{busy=false;}
  });
  await load();
}
window.addEventListener('hashchange',()=>location.reload());
if(eventId && hostKey && !playerKey)host();else if(eventId && playerKey && !hostKey)player();else if(!location.hash)home();else{app.replaceChildren(node('div','fallback','This invite link is incomplete. Ask your host for your private link.'));}
