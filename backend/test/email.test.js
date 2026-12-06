const test = require('node:test');
const assert = require('node:assert/strict');
const nodemailer = require('nodemailer');
const { sendWelcomeEmail, sendLoginEmail, sendVerificationEmail } = require('../src/services/email.service');
test('upgraded Nodemailer builds all account emails without network and escapes user content', async () => {
 const saved = Object.fromEntries(['SMTP_USER','SMTP_PASS','FRONTEND_URL'].map(key=>[key,process.env[key]]));
 const messages=[];
 const transport=()=>({sendMail:async options=>{const result=await nodemailer.createTransport({jsonTransport:true}).sendMail(options);messages.push(JSON.parse(result.message));}});
 try {
  process.env.SMTP_USER='sender@example.invalid';process.env.SMTP_PASS='fixture-only';process.env.FRONTEND_URL='javascript:alert(1)';
  await sendWelcomeEmail('recipient@example.invalid','<img src=x onerror=alert(1)>',{transport});
  await sendLoginEmail('recipient@example.invalid','<b>author</b>',{transport});
  await sendVerificationEmail('recipient@example.invalid','<123456>',{transport});
  assert.equal(messages.length,3);
  for(const message of messages) {assert.equal(message.to[0].address,'recipient@example.invalid');assert.doesNotMatch(message.html,/href="javascript:/);}
  assert.match(messages[0].html,/&lt;img/);assert.doesNotMatch(messages[0].html,/safest routes|nearby users/);
  assert.match(messages[1].html,/&lt;b&gt;author/);assert.match(messages[2].html,/&lt;123456&gt;/);
 } finally {for(const [key,value] of Object.entries(saved)) {if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});
