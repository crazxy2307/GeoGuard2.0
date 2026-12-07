const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const crypto = require('node:crypto');
const { MongoMemoryServer } = require('mongodb-memory-server');
process.env.NODE_ENV = 'test'; process.env.JWT_SECRET = 'isolated-oauth-test-secret';
process.env.FRONTEND_URL = 'http://localhost:5173'; process.env.AUTH_RETURN_ORIGINS = 'http://localhost:4173';
const { BrowserStateStore, finishOAuth, replayOAuthCallback, exchangeOAuth } = require('../src/services/oauthFlow');
const { OAuthAttempt, OAuthTicket } = require('../src/models/oauthFlow');
const User = require('../src/models/user');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const stateStore = new BrowserStateStore();
let mongo, app, user;
before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: '8.2.3' } }); await mongoose.connect(mongo.getUri());
  await Promise.all([OAuthAttempt.init(), OAuthTicket.init()]);
  user = await User.create({ email: 'oauth@example.invalid', name: 'OAuth test' });
  app = express(); app.use(express.json());
  app.get('/api/auth/start', (req,res,next) => stateStore.store(req,{},(error,state) => error ? next(error) : res.json({state})));
  app.get('/api/auth/finish', replayOAuthCallback, (req,res,next) => stateStore.verify(req,req.query.state,{},(error,valid) => { if(error)return next(error); if(!valid)return res.sendStatus(401); req.user=user; return finishOAuth(req,res,next); }));
  app.post('/api/auth/oauth/exchange', exchangeOAuth);
  app.use((error,req,res,next) => res.status(error.status || 500).json({error:error.message}));
});
after(async () => { await mongoose.disconnect(); await mongo?.stop(); });
async function start() { const agent=request.agent(app); const result=await agent.get('/api/auth/start').query({returnOrigin:'http://localhost:4173'}).expect(200); return {agent,state:result.body.state}; }
test('OAuth state is browser-bound, short lived, hashed and consumed only by its owner', async () => {
  await request(app).get('/api/auth/start').query({returnOrigin:'https://attacker.invalid'}).expect(400);
  const {agent,state}=await start();
  const attempt=await OAuthAttempt.findById(hash(state)); assert.ok(attempt); assert.notEqual(attempt.bindingHash,state);
  await request(app).get('/api/auth/finish').query({state}).expect(401);
  const callback=await agent.get('/api/auth/finish').query({state}).expect(302);
  assert.match(callback.headers.location,/^http:\/\/localhost:4173\/auth\/callback#code=[a-f0-9]{64}$/);
  assert.ok(!callback.headers.location.includes('token='));
  await agent.get('/api/auth/finish').query({state}).expect(401);
  const expired=await start(); await OAuthAttempt.updateOne({_id:hash(expired.state)},{$set:{expiresAt:new Date(Date.now()-1000)}});
  await expired.agent.get('/api/auth/finish').query({state:expired.state}).expect(401);
});
test('OAuth code requires matching browser and allowed origin, is single-use and yields an ordinary authenticated response', async () => {
  const {agent,state}=await start(); const callback=await agent.get('/api/auth/finish').query({state}).expect(302);
  const code=new URLSearchParams(new URL(callback.headers.location).hash.slice(1)).get('code');
  const ticket=await OAuthTicket.findById(hash(code)); assert.ok(ticket); assert.equal(String(ticket.userId),String(user._id));
  await request(app).post('/api/auth/oauth/exchange').set('Origin','http://localhost:4173').send({code}).expect(401);
  await agent.post('/api/auth/oauth/exchange').set('Origin','https://attacker.invalid').send({code}).expect(401);
  const result=await agent.post('/api/auth/oauth/exchange').set('Origin','http://localhost:4173').send({code}).expect(200);
  assert.ok(result.body.token); assert.equal(result.body.user.password,undefined); assert.equal(result.body.user.email,user.email);
  await agent.post('/api/auth/oauth/exchange').set('Origin','http://localhost:4173').send({code}).expect(401);
});
test('expired completion codes and disabled accounts cannot sign in', async () => {
  for (const disabled of [false,true]) {
    const {agent,state}=await start(); const callback=await agent.get('/api/auth/finish').query({state}).expect(302);
    const code=new URLSearchParams(new URL(callback.headers.location).hash.slice(1)).get('code');
    if(disabled) await User.updateOne({_id:user._id},{$set:{isActive:false}});
    else await OAuthTicket.updateOne({_id:hash(code)},{$set:{expiresAt:new Date(Date.now()-1000)}});
    await agent.post('/api/auth/oauth/exchange').set('Origin','http://localhost:4173').send({code}).expect(401);
  }
});
test('a repeated callback from the same browser gets a fresh code; other browsers and late repeats do not', async () => {
  await User.updateOne({_id:user._id},{$set:{isActive:true}});
  // Android Chrome may cancel the first callback after it consumed the state and re-send it before
  // the clearing response arrives, so the browser still presents its original binding cookie.
  const started=await request(app).get('/api/auth/start').query({returnOrigin:'http://localhost:4173'}).expect(200);
  const state=started.body.state, stateCookie=started.headers['set-cookie'].find(c=>c.startsWith('gg_oauth_state=')).split(';')[0];
  const first=await request(app).get('/api/auth/finish').set('Cookie',stateCookie).query({state}).expect(302);
  const repeat=await request(app).get('/api/auth/finish').set('Cookie',stateCookie).query({state}).expect(302);
  const codeOf=response=>new URLSearchParams(new URL(response.headers.location).hash.slice(1)).get('code');
  assert.notEqual(codeOf(first),codeOf(repeat));
  const finishCookie=repeat.headers['set-cookie'].find(c=>c.startsWith('gg_oauth_finish=')).split(';')[0];
  const result=await request(app).post('/api/auth/oauth/exchange').set('Origin','http://localhost:4173').set('Cookie',finishCookie).send({code:codeOf(repeat)}).expect(200);
  assert.equal(result.body.user.email,user.email);
  await request(app).get('/api/auth/finish').query({state}).expect(401);
  await OAuthAttempt.updateOne({_id:hash(state)},{$set:{consumedAt:new Date(Date.now()-61000)}});
  await request(app).get('/api/auth/finish').set('Cookie',stateCookie).query({state}).expect(401);
});
