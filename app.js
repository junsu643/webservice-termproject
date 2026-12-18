import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const hash=(pw,salt=randomBytes(16).toString('hex'))=>salt+':'+scryptSync(pw,salt,64).toString('hex');
const verify=(pw,saved)=>timingSafeEqual(Buffer.from(hash(pw,saved.split(':')[0])),Buffer.from(saved));
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};

export function createApp({path=':memory:',adminPassword}={}){
  const db=new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,username TEXT UNIQUE NOT NULL,password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'USER',status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN('PENDING','APPROVED','REJECTED')));
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),
    admin_id INTEGER NOT NULL REFERENCES users(id),result TEXT NOT NULL,at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),date TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN('INCOME','FIXED','EXPENSE')),amount INTEGER NOT NULL CHECK(amount>0),memo TEXT NOT NULL,
    request_id TEXT,UNIQUE(user_id,request_id));
  CREATE TABLE IF NOT EXISTS closings(user_id INTEGER NOT NULL REFERENCES users(id),month TEXT NOT NULL,PRIMARY KEY(user_id,month));`);
  if(adminPassword && !db.prepare("SELECT 1 FROM users WHERE role='ADMIN'").get())
    db.prepare("INSERT INTO users(username,password,role,status) VALUES('admin',?,'ADMIN','APPROVED')").run(hash(adminPassword));
  const get=(sql,...a)=>db.prepare(sql).get(...a), all=(sql,...a)=>db.prepare(sql).all(...a), run=(sql,...a)=>db.prepare(sql).run(...a);
  const tx=work=>{db.exec('BEGIN IMMEDIATE');try{const r=work();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
  const month=m=>/^20\d\d-(0[1-9]|1[0-2])$/.test(m)?m:fail(400,'연월 형식이 올바르지 않습니다.');
  const open=(uid,m)=>{if(get('SELECT 1 FROM closings WHERE user_id=? AND month=?',uid,m))fail(409,'마감한 달은 수정할 수 없습니다.');};
  const input=b=>{
    const {date,type,amount,memo=''}=b||{};
    const d=new Date(date+'T00:00:00Z');
    if(typeof date!=='string'||!/^20\d\d-\d\d-\d\d$/.test(date)||isNaN(d)||d.toISOString().slice(0,10)!==date)fail(400,'날짜를 확인하세요.');
    if(!['INCOME','FIXED','EXPENSE'].includes(type))fail(400,'구분을 확인하세요.');
    if(!Number.isInteger(amount)||amount<1||amount>1e12)fail(400,'금액은 1 이상의 정수여야 합니다.');
    if(typeof memo!=='string'||memo.length>50)fail(400,'메모는 50자 이하입니다.');
    return [date,type,amount,memo.trim()];
  };

  const app=express();
  app.use(express.json({limit:'8kb'}));
  app.use(express.static(fileURLToPath(new URL('./public',import.meta.url))));
  const creds=b=>{
    if(!/^[a-z0-9_]{3,20}$/.test(b?.username)||typeof b.password!=='string'||b.password.length<8||b.password.length>100)
      fail(400,'아이디는 영문 소문자·숫자 3~20자, 비밀번호는 8자 이상입니다.');
    return b;
  };
  app.post('/api/signup',(req,res)=>{
    const {username,password}=creds(req.body);
    if(get('SELECT 1 FROM users WHERE username=?',username))fail(409,'이미 있는 아이디입니다.');
    run('INSERT INTO users(username,password) VALUES(?,?)',username,hash(password));
    res.status(201).json({message:'가입 신청 완료. 관리자 승인 후 로그인할 수 있습니다.'});
  });
  app.post('/api/login',(req,res)=>{
    const {username,password}=creds(req.body);
    const u=get('SELECT * FROM users WHERE username=?',username);
    if(!u||!verify(password,u.password))fail(401,'아이디 또는 비밀번호가 다릅니다.');
    if(u.status!=='APPROVED')fail(403,u.status==='PENDING'?'승인 대기 중입니다.':'가입이 거절되었습니다.');
    const token=randomBytes(32).toString('hex');
    run('INSERT INTO sessions VALUES(?,?,?)',token,u.id,Date.now()+7200000);
    res.json({token,username:u.username,role:u.role});
  });
  app.use('/api',(req,_res,next)=>{
    req.token=(req.get('Authorization')||'').replace('Bearer ','');
    req.user=get('SELECT u.id,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?',req.token,Date.now());
    if(!req.user)fail(401,'로그인이 필요합니다.');
    next();
  });
  app.post('/api/logout',(req,res)=>{run('DELETE FROM sessions WHERE token=?',req.token);res.json({});});
  const admin=(req,_res,next)=>{if(req.user.role!=='ADMIN')fail(403,'관리자만 가능합니다.');next();};
  app.get('/api/admin/users',admin,(_req,res)=>res.json(all("SELECT id,username,status FROM users WHERE role='USER' ORDER BY id DESC")));
  app.post('/api/admin/users/:id/review',admin,(req,res)=>{
    const result=req.body?.result;
    if(!['APPROVED','REJECTED','REVOKED'].includes(result))fail(400,'처리 종류를 확인하세요.');
    tx(()=>{
      const [from,to]=result==='REVOKED'?['APPROVED','REJECTED']:['PENDING',result];
      if(!run("UPDATE users SET status=? WHERE id=? AND status=? AND role='USER'",to,req.params.id,from).changes)
        fail(409,'현재 상태에서는 처리할 수 없습니다.');
      if(result==='REVOKED')run('DELETE FROM sessions WHERE user_id=?',req.params.id);
      run('INSERT INTO reviews(user_id,admin_id,result) VALUES(?,?,?)',req.params.id,req.user.id,result);
    });
    res.json({});
  });
  // 가계부는 일반 회원 본인 데이터만 다룹니다.
  app.use('/api',(req,_res,next)=>{if(req.user.role!=='USER')fail(403,'회원 전용입니다.');next();});
  app.get('/api/months/:m',(req,res)=>{
    const m=month(req.params.m),id=req.user.id;
    res.json({closed:!!get('SELECT 1 FROM closings WHERE user_id=? AND month=?',id,m),
      entries:all('SELECT id,date,type,amount,memo FROM entries WHERE user_id=? AND substr(date,1,7)=? ORDER BY date,id',id,m)});
  });
  app.post('/api/entries',(req,res)=>{
    const v=input(req.body),rid=req.body.requestId;
    if(typeof rid!=='string'||!rid||rid.length>60)fail(400,'요청 ID가 필요합니다.');
    open(req.user.id,v[0].slice(0,7));
    if(get('SELECT 1 FROM entries WHERE user_id=? AND request_id=?',req.user.id,rid))fail(409,'이미 저장한 요청입니다.');
    run('INSERT INTO entries(user_id,date,type,amount,memo,request_id) VALUES(?,?,?,?,?,?)',req.user.id,...v,rid);
    res.status(201).json({});
  });
  const own=req=>{
    const e=get('SELECT * FROM entries WHERE id=? AND user_id=?',req.params.id,req.user.id);
    if(!e)fail(404,'내역을 찾을 수 없습니다.');
    open(req.user.id,e.date.slice(0,7));return e;
  };
  app.put('/api/entries/:id',(req,res)=>{
    const e=own(req),v=input(req.body);open(req.user.id,v[0].slice(0,7));
    run('UPDATE entries SET date=?,type=?,amount=?,memo=? WHERE id=?',...v,e.id);res.json({});
  });
  app.delete('/api/entries/:id',(req,res)=>{run('DELETE FROM entries WHERE id=?',own(req).id);res.json({});});
  app.post('/api/months/:m/copy-fixed',(req,res)=>{
    const m=month(req.params.m),id=req.user.id,[y,n]=m.split('-').map(Number);
    const prev=new Date(Date.UTC(y,n-2)).toISOString().slice(0,7),last=new Date(Date.UTC(y,n,0)).getUTCDate();
    tx(()=>{
      open(id,m);
      const q="SELECT * FROM entries WHERE user_id=? AND type='FIXED' AND substr(date,1,7)=?";
      if(get(q,id,m))fail(409,'이번 달에 이미 고정지출이 있습니다.');
      const rows=all(q,id,prev);
      if(!rows.length)fail(409,'지난달 고정지출이 없습니다.');
      for(const r of rows)run("INSERT INTO entries(user_id,date,type,amount,memo) VALUES(?,?,'FIXED',?,?)",
        id,m+'-'+String(Math.min(Number(r.date.slice(8)),last)).padStart(2,'0'),r.amount,r.memo);
    });
    res.status(201).json({});
  });
  app.post('/api/months/:m/close',(req,res)=>{run('INSERT OR IGNORE INTO closings VALUES(?,?)',req.user.id,month(req.params.m));res.json({});});
  app.delete('/api/months/:m/close',(req,res)=>{run('DELETE FROM closings WHERE user_id=? AND month=?',req.user.id,month(req.params.m));res.json({});});
  app.use((e,_req,res,_next)=>{if(!e.status)console.error(e);res.status(e.status||500).json({message:e.status?e.message:'서버 오류'});});
  return {app,db};
}
