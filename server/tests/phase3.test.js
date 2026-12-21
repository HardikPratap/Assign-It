import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import supertest from 'supertest';
import {app} from '../index.js';
import User from '../models/userModel.js';
import Notice from '../models/Notification.js';
import Task from '../models/taskModel.js';
import RateLimit from '../models/rateLimitModel.js';
import {setupTestDB,teardownTestDB} from './setup.js';
import { validateServerEnvironment } from '../utils/env.js';
const request=supertest(app);
let admin, member, adminCookie, memberCookie, adminCsrf, memberCsrf;
const password='StrongPassword123!';
const csrf=cookies=>cookies.find(c=>c.startsWith('csrf_token=')).split(';')[0].slice(11);
beforeAll(async()=>{
 await setupTestDB();
 admin=await User.create({name:'Admin',title:'Admin',role:'Admin',isAdmin:true,email:'phase3-admin@example.test',password});
 member=await User.create({name:'Member',title:'Dev',role:'Dev',email:'phase3-member@example.test',password});
 for(const user of [admin,member]){
  const response=await request.post('/api/user/login').send({email:user.email,password}).expect(200);
  if(user.isAdmin){adminCookie=response.headers['set-cookie'];adminCsrf=csrf(adminCookie);}
  else{memberCookie=response.headers['set-cookie'];memberCsrf=csrf(memberCookie);}
 }
});
afterAll(teardownTestDB);
beforeEach(async()=>{await RateLimit.deleteMany({});});
const provision=email=>request.post('/api/user/register').set('Cookie',adminCookie).send({name:'Pending',role:'Dev',title:'Dev',email}).expect(201);
const redeem=(token,newPassword=password)=>request.post('/api/user/setup-password').send({token,password:newPassword});
test('server environment validation names missing settings without exposing values',()=>{
 expect(()=>validateServerEnvironment({NODE_ENV:'production'})).toThrow(
  'Missing required server environment variables: MONGODB_URI, JWT_SECRET, ALLOWED_ORIGINS'
 );
 expect(()=>validateServerEnvironment({
  NODE_ENV:'production',
  MONGODB_URI:'mongodb://isolated-preview.example',
  JWT_SECRET:'short',
  ALLOWED_ORIGINS:'https://preview.example',
 })).toThrow('JWT_SECRET must be at least 32 characters.');
 expect(()=>validateServerEnvironment({
  NODE_ENV:'test',
 })).not.toThrow();
});
test('random hashed tokens expire and redemption is atomic under concurrent requests',async()=>{
 const p=await provision('phase3-race@example.test');const token=p.body.passwordSetupToken;
 expect(Buffer.from(token,'base64url')).toHaveLength(32);expect(p.headers['cache-control']).toBe('no-store');
 const doc=await User.findById(p.body._id).select('+passwordSetupTokenHash +passwordSetupExpires');
 expect(doc.passwordSetupTokenHash).toBe(crypto.createHash('sha256').update(token).digest('hex'));
 expect(+doc.passwordSetupExpires-Date.now()).toBeGreaterThan(23*3600000);
 const attempts=await Promise.all(Array.from({length:6},(_,i)=>redeem(token,`ConcurrentPassword${i}!`)));
 expect(attempts.filter(r=>r.status===200)).toHaveLength(1);
 expect(attempts.filter(r=>r.status===400)).toHaveLength(5);
 const winner=attempts.findIndex(r=>r.status===200);
 const stored=await User.findById(p.body._id).select('+passwordSetupRequired +passwordSetupTokenHash +passwordSetupExpires');
 expect(await stored.matchPassword(`ConcurrentPassword${winner}!`)).toBe(true);
 expect(stored.passwordSetupRequired).toBe(false);expect(stored.passwordSetupTokenHash).toBeUndefined();
 await redeem(token).expect(400);
 const expired=await provision('phase3-expired@example.test');
 await User.findByIdAndUpdate(expired.body._id,{$set:{passwordSetupExpires:new Date(Date.now()-1)}});
 await redeem(expired.body.passwordSetupToken).expect(400);
});
test('disabled accounts and pending accounts cannot use sessions or provision members',async()=>{
 const p=await provision('phase3-disabled@example.test');await User.findByIdAndUpdate(p.body._id,{$set:{isActive:false}});
 await redeem(p.body.passwordSetupToken).expect(400);
 await request.post('/api/user/login').send({email:'phase3-disabled@example.test',password}).expect(401);
 const pending=await provision('phase3-pending@example.test');const token=jwt.sign({userId:pending.body._id},process.env.JWT_SECRET);
 await request.get('/api/user/notifications').set('Cookie',`token=${token}`).expect(401);
 await User.findByIdAndUpdate(admin.id,{$set:{isActive:false}});
 try{await request.get('/api/user/get-team').set('Cookie',adminCookie).expect(401);
 await request.post('/api/user/register').set('Cookie',adminCookie).send({name:'Forged',role:'Dev',title:'Dev',email:'forged@example.test'}).expect(400);
 }finally{await User.findByIdAndUpdate(admin.id,{$set:{isActive:true}});}
 await request.post('/api/user/register').set('Cookie',memberCookie).send({name:'Forged',role:'Dev',title:'Dev',email:'forged-member@example.test'}).expect(403);
});
test('notification query operators and foreign notices cannot modify another member data',async()=>{
 const notice=await Notice.create({team:[admin.id],text:'private'});
 await request.put('/api/user/read-noti?id[$ne]=000000000000000000000000&isReadType=single').set('Cookie',memberCookie).set('X-CSRF-Token',memberCsrf).send({}).expect(400);
 await request.put(`/api/user/read-noti?id=${notice.id}&isReadType=single`).set('Cookie',memberCookie).set('X-CSRF-Token',memberCsrf).send({}).expect(201);
 expect((await Notice.findById(notice.id)).isRead).toHaveLength(0);
});
test('malformed inputs are rejected and legitimate member and admin task workflows work',async()=>{
 await redeem({$ne:null}).expect(400);
 await request.post('/api/user/register').send({name:'Weak',role:'Dev',title:'Dev',email:'weak@example.test',password:'x'}).expect(400);
 await request.post('/api/user/register').send({name:{$ne:null},role:'Dev',title:'Dev',email:'bad@example.test',password}).expect(400);
 await request.put('/api/user/profile').set('Cookie',memberCookie).set('X-CSRF-Token',memberCsrf).send({_id:member.id,name:'Updated',title:'Dev'}).expect(201);
 const task=await Task.create({title:'Task',team:[member.id],subTasks:[{title:'Sub'}]});
 await request.get('/api/task?stage=&isTrashed=&search=').set('Cookie',memberCookie).expect(200);
 await request.put(`/api/task/change-stage/${task.id}`).set('Cookie',memberCookie).set('X-CSRF-Token',memberCsrf).send({stage:'completed'}).expect(200);
 await request.put(`/api/task/change-status/${task.id}/${task.subTasks[0].id}`).set('Cookie',memberCookie).set('X-CSRF-Token',memberCsrf).send({status:true}).expect(200);
 await request.delete('/api/task/delete-restore?actionType=deleteAll').set('Cookie',adminCookie).set('X-CSRF-Token',adminCsrf).expect(200);
});
test('headers protect preflights errors and denied origins',async()=>{
 const responses=await Promise.all([
 request.get('/').set('Origin','https://unapproved.example'),
 request.options('/api/user/login').set('Origin','http://localhost:3000').set('Access-Control-Request-Method','POST'),
 request.post('/api/user/login').type('json').send('{'),
 ]);
 expect(responses.map(r=>r.status)).toEqual([403,204,400]);
 for(const r of responses){expect(r.headers['x-content-type-options']).toBe('nosniff');expect(r.headers['x-frame-options']).toBe('DENY');expect(r.headers['referrer-policy']).toBe('no-referrer');}
});
