import { mkdirSync } from 'node:fs';
import { createApp } from './app.js';
mkdirSync('data',{recursive:true});
const {app}=createApp({path:'data/ledger.sqlite',adminPassword:process.env.ADMIN_PASSWORD});
const port=process.env.PORT||3000;
app.listen(port,'0.0.0.0',()=>console.log('http://localhost:'+port));
