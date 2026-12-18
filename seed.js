import { mkdirSync } from 'node:fs';
import { randomBytes, scryptSync } from 'node:crypto';
import { createApp } from './app.js';
const pw=process.env.SEED_PASSWORD;
if(!pw||pw.length<8){console.error('SEED_PASSWORD(8자 이상)를 설정하세요.');process.exit(1);}
mkdirSync('data',{recursive:true});
const {db}=createApp({path:'data/ledger.sqlite'});
function user(name,role){
  const salt=randomBytes(16).toString('hex');
  db.prepare("INSERT OR IGNORE INTO users(username,password,role,status) VALUES(?,?,?,'APPROVED')")
    .run(name,salt+':'+scryptSync(pw,salt,64).toString('hex'),role);
  return db.prepare('SELECT id FROM users WHERE username=?').get(name).id;
}
user('manager1','ADMIN');
const add=db.prepare('INSERT OR IGNORE INTO entries(user_id,date,type,amount,memo,request_id) VALUES(?,?,?,?,?,?)');
const samples={
  alice:{INCOME:[[10,600000,'아르바이트'],[1,400000,'용돈']],FIXED:[[5,350000,'월세'],[15,45000,'통신비']],
    EXPENSE:[[2,8500,'점심'],[4,4500,'커피'],[9,32000,'교재'],[12,12000,'저녁'],[16,23000,'생필품']]},
  bob:{INCOME:[[25,900000,'장학금']],FIXED:[[3,55000,'통신비'],[10,60000,'헬스장']],
    EXPENSE:[[1,15000,'치킨'],[6,2800,'편의점'],[11,48000,'옷'],[14,9000,'영화']]}
};
for(const [name,groups] of Object.entries(samples)){
  const id=user(name,'USER');
  for(const month of ['2026-11','2026-12'])for(const [type,rows] of Object.entries(groups))
    for(const [day,amount,memo] of rows){
      const date=month+'-'+String(day).padStart(2,'0');
      add.run(id,date,type,amount,memo,`seed-${date}-${memo}`);
    }
}
console.log('예시 데이터를 넣었습니다.');
