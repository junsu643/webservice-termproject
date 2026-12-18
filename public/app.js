const $=s=>document.querySelector(s), won=n=>n.toLocaleString('ko-KR')+'원';
const label={INCOME:'수입',FIXED:'고정지출',EXPENSE:'일일 지출',PENDING:'대기',APPROVED:'승인',REJECTED:'거절'};
let token='',editing=null,closed=false,rid=crypto.randomUUID?.()??String(Math.random());
const newId=()=>rid=Date.now()+'-'+Math.random();
async function api(url,method='GET',body){
  const r=await fetch('/api/'+url,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:body&&JSON.stringify(body)});
  const d=await r.json();if(!r.ok)throw new Error(d.message);return d;
}
const safe=fn=>async e=>{e?.preventDefault?.();$('#msg').textContent='';try{await fn(e);}catch(err){$('#msg').textContent=err.message;}};
const el=(tag,text,click)=>{const n=document.createElement(tag);n.textContent=text;if(click)n.onclick=safe(click);return n;};
async function users(){
  $('#users').replaceChildren(...(await api('admin/users')).map(u=>{
    const li=el('li',`${u.username} (${label[u.status]}) `);
    if(u.status==='PENDING')for(const s of ['APPROVED','REJECTED'])li.append(el('button',label[s],async()=>{await api(`admin/users/${u.id}/review`,'POST',{result:s});await users();}));
    else if(u.status==='APPROVED')li.append(el('button','승인 취소',async()=>{
      if(!confirm(u.username+' 회원의 승인을 취소할까요?'))return;
      await api(`admin/users/${u.id}/review`,'POST',{result:'REVOKED'});await users();
    }));
    return li;
  }));
}
function reset(){editing=null;newId();$('#entry').reset();$('#entry').date.value=$('#month').value+'-01';}
async function load(){
  const m=$('#month').value;if(!m)return;
  $('#year').value=m.slice(0,4);$('#mon').value=m.slice(5);
  const d=await api('months/'+m);closed=d.closed;
  const total=(t,list=d.entries)=>list.filter(e=>e.type===t).reduce((s,e)=>s+e.amount,0);
  const [i,f,x]=['INCOME','FIXED','EXPENSE'].map(t=>total(t));
  $('#sum').replaceChildren(...[['총수입',i],['고정지출',f],['일일 지출',x],['남은 돈',i-f-x]].map(([name,v])=>{
    const box=el('div',name);box.append(el('b',won(v)));return box;
  }));
  $('#close').textContent=closed?'마감 해제':'이 달 마감';
  const [y,n]=m.split('-').map(Number),cells=[...'일월화수목금토'].map(w=>el('b',w));
  for(let k=new Date(y,n-1,1).getDay();k>0;k--)cells.push(el('span',''));
  for(let day=1;day<=new Date(y,n,0).getDate();day++){
    const date=m+'-'+String(day).padStart(2,'0'),list=d.entries.filter(e=>e.date===date);
    const cell=el('button',String(day),()=>{reset();$('#entry').date.value=date;$('#entry').amount.focus();});
    const inc=total('INCOME',list),fix=total('FIXED',list),out=total('EXPENSE',list);
    for(const [value,sign,color] of [[inc,'+','#1d5fd1'],[fix,'-','#7b3fe4'],[out,'-','#c62828']])if(value){
      const line=el('div',sign+value.toLocaleString('ko-KR'));line.style.color=color;cell.append(line);
    }
    cells.push(cell);
  }
  $('#cal').replaceChildren(...cells);
  $('#list').replaceChildren(...d.entries.map(e=>{
    const li=el('li',`${e.date} ${label[e.type]} `),num=el('b',(e.type==='INCOME'?'+':'-')+won(e.amount));
    num.style.color={INCOME:'#1d5fd1',FIXED:'#7b3fe4',EXPENSE:'#c62828'}[e.type];
    li.append(num,' '+e.memo+' ');
    if(!closed)li.append(el('button','수정',()=>{editing=e.id;for(const k of ['date','type','amount','memo'])$('#entry')[k].value=e[k];}),
      el('button','삭제',async()=>{if(confirm('삭제할까요?')){await api('entries/'+e.id,'DELETE');await load();}}));
    return li;
  }));
}
async function enter(d){
  token=d.token;$('#auth').hidden=true;$('#logout').hidden=false;
  $('#who').textContent=d.username+(d.role==='ADMIN'?' (관리자)':'')+' 님 ';
  if(d.role==='ADMIN'){$('#admin').hidden=false;await users();}
  else{$('#book').hidden=false;$('#month').value=new Date().toLocaleDateString('sv').slice(0,7);reset();await load();}
}
$('#auth').onsubmit=safe(async e=>{
  const d=await api(e.submitter.value,'POST',Object.fromEntries(new FormData(e.target)));
  if(!d.token){$('#msg').textContent=d.message;return;}
  localStorage.setItem('login',JSON.stringify(d));e.target.reset();await enter(d);
});
$('#logout').onclick=safe(async()=>{localStorage.removeItem('login');await api('logout','POST').catch(()=>{});location.reload();});
$('#month').onchange=safe(async()=>{reset();await load();});
$('#entry').onsubmit=safe(async e=>{
  const b=Object.fromEntries(new FormData(e.target));b.amount=Number(b.amount);
  await api(editing?'entries/'+editing:'entries',editing?'PUT':'POST',{...b,requestId:rid});
  $('#month').value=b.date.slice(0,7);reset();await load();
});
$('#entry').onreset=()=>{editing=null;};
$('#copy').onclick=safe(async()=>{await api(`months/${$('#month').value}/copy-fixed`,'POST');await load();});
$('#close').onclick=safe(async()=>{await api(`months/${$('#month').value}/close`,closed?'DELETE':'POST');await load();});
for(let y=2020;y<=2035;y++)$('#year').add(new Option(y+'년',String(y)));
for(let n=1;n<=12;n++)$('#mon').add(new Option(n+'월',String(n).padStart(2,'0')));
$('#year').onchange=$('#mon').onchange=()=>{$('#month').value=$('#year').value+'-'+$('#mon').value;$('#month').onchange();};
const saved=localStorage.getItem('login');
if(saved)enter(JSON.parse(saved)).catch(()=>{localStorage.removeItem('login');location.reload();});
