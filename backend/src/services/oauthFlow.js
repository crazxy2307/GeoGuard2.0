const crypto = require('node:crypto');
const { OAuthAttempt, OAuthTicket } = require('../models/oauthFlow');
const { generateToken } = require('../middleware/auth');
const User = require('../models/user');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const random = () => crypto.randomBytes(32).toString('hex');
const valid = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const REPLAY_WINDOW_MS = 60000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/api/auth' });
const cookie = (req, name) => { const values=(req.get('Cookie')||'').split(';').map(pair=>pair.trim().split('='));return values.find(([key])=>key===name)?.[1]; };
function allowedOrigins() {
 return [...new Set([process.env.FRONTEND_URL || 'http://localhost:5173', ...(process.env.AUTH_RETURN_ORIGINS || '').split(',')].filter(Boolean).map(value=>new URL(value.trim()).origin))];
}
function returnOrigin(req) {
 const allowed=allowedOrigins(), requested=req.query.returnOrigin;
 if(requested && !allowed.includes(requested)) throw Object.assign(new Error('Sign-in return origin is not allowed.'),{status:400});
 return requested || allowed[0];
}
class BrowserStateStore {
 store(req, meta, done) {
  (async()=>{const state=random(),binding=random(),origin=returnOrigin(req);
   await OAuthAttempt.create({_id:hash(state),bindingHash:hash(binding),returnOrigin:origin,expiresAt:new Date(Date.now()+600000)});
   req.res.cookie('gg_oauth_state',binding,{...cookieOptions(),maxAge:600000});done(null,state);
  })().catch(done);
 }
 verify(req, state, meta, done) {
  (async()=>{const binding=cookie(req,'gg_oauth_state');req.res.clearCookie('gg_oauth_state',cookieOptions());
   if(!valid(state)||!valid(binding))return done(null,false,{message:'Sign-in expired or was not started in this browser.'});
   const attempt=await OAuthAttempt.findOneAndUpdate({_id:hash(state),bindingHash:hash(binding),expiresAt:{$gt:new Date()},consumedAt:null},{$set:{consumedAt:new Date()}});
   if(!attempt)return done(null,false,{message:'Sign-in expired or was already used.'});
   req.oauthReturnOrigin=attempt.returnOrigin;req.oauthAttemptId=attempt._id;done(null,true);
  })().catch(done);
 }
}
async function finishOAuth(req,res,next) {
 try {
  if(!req.oauthReturnOrigin || !allowedOrigins().includes(req.oauthReturnOrigin) || !req.user?.isActive) return res.status(401).json({error:'Sign-in session is invalid.'});
  if(req.oauthAttemptId) await OAuthAttempt.updateOne({_id:req.oauthAttemptId},{$set:{userId:req.user._id}});
  const code=random(),binding=random();
  await OAuthTicket.create({_id:hash(code),bindingHash:hash(binding),returnOrigin:req.oauthReturnOrigin,userId:req.user._id,expiresAt:new Date(Date.now()+60000)});
  res.cookie('gg_oauth_finish',binding,{...cookieOptions(),maxAge:60000});res.set('Referrer-Policy','no-referrer');
  res.redirect(`${req.oauthReturnOrigin}/auth/callback#code=${code}`);
 } catch(error){next(error);}
}
// Android Chrome can cancel and re-send the provider callback (e.g. when an installed web app's
// navigation crosses origins). The first request consumes the state and the provider code; a repeat
// from the same browser (same state and binding cookie) within a minute receives a fresh single-use
// completion code for the user that request signed in, instead of a failure. Runs before passport,
// so the provider code is never exchanged twice.
async function replayOAuthCallback(req,res,next) {
 try {
  const state=req.query.state,binding=cookie(req,'gg_oauth_state');
  if(!valid(state)||!valid(binding))return next();
  const query={_id:hash(state),bindingHash:hash(binding),expiresAt:{$gt:new Date()},consumedAt:{$gt:new Date(Date.now()-REPLAY_WINDOW_MS)}};
  let attempt=await OAuthAttempt.findOne(query);
  if(!attempt)return next();
  for(let wait=0;!attempt?.userId&&wait<40;wait++){await sleep(250);attempt=await OAuthAttempt.findOne(query);}
  res.clearCookie('gg_oauth_state',cookieOptions());
  if(!attempt?.userId)return res.status(401).json({error:'Sign-in session is invalid.'});
  req.oauthReturnOrigin=attempt.returnOrigin;req.user=await User.findOne({_id:attempt.userId,isActive:true});
  return finishOAuth(req,res,next);
 } catch(error){next(error);}
}
async function exchangeOAuth(req,res,next) {
 try {
  const code=req.body?.code,binding=cookie(req,'gg_oauth_finish'),origin=req.get('Origin');
  if(!valid(code)||!valid(binding)||!allowedOrigins().includes(origin))return res.status(401).json({error:'Sign-in code is invalid or expired. Start sign-in again.'});
  const ticket=await OAuthTicket.findOneAndDelete({_id:hash(code),bindingHash:hash(binding),returnOrigin:origin,expiresAt:{$gt:new Date()}});
  if(!ticket)return res.status(401).json({error:'Sign-in code is invalid or expired. Start sign-in again.'});
  res.clearCookie('gg_oauth_finish',cookieOptions());
  const user=await User.findOne({_id:ticket.userId,isActive:true});
  if(!user)return res.status(401).json({error:'Account unavailable.'});
  res.json({user,token:generateToken(user._id)});
 }catch(error){next(error);}
}
module.exports={BrowserStateStore,finishOAuth,replayOAuthCallback,exchangeOAuth,allowedOrigins};
