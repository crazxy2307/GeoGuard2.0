import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { put, get, list } from '../src/services/offline/database.js';
import { enqueueReport, flushReports, retryReport } from '../src/services/offline/reportQueue.js';
import { reportTransport } from '../src/services/offline/reportTransport.js';
import { synchronizeBackgroundReports, displayPush } from '../src/services/offline/backgroundWorker.js';
import { claimAlert } from '../src/services/offline/alertReceipts.js';
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
test('metadata acknowledgement survives attachment failure and retry never creates another incident', async () => {
  const owner='metadata-test', file=new File([new Uint8Array([1,2,3])],'voice.webm',{type:'audio/webm'});
  const report=await enqueueReport(owner,{title:'Offline report',category:'hazard',lat:0,lng:0},[file]);
  let created=0,attached=0;
  const send=async()=>{created++;return{incident:{id:'server-report'}};};
  const attach=async(id,payload)=>{attached++;assert.equal(id,'server-report');assert.deepEqual(payload.uploadIds,['upload-one']);return{incident:{id}};};
  await flushReports(owner,{send,attach,isCurrent:()=>true,upload:async()=>{throw new Error('Interrupted upload');}});
  let saved=await get('pendingReports',owner,report.id);
  assert.equal(saved.serverId,'server-report');assert.equal(saved.status,'failed');assert.equal((await list('pendingMedia',owner)).length,1);
  await retryReport(owner,saved);
  await flushReports(owner,{send,attach,isCurrent:()=>true,upload:async()=>({urls:[{url:'https://example.invalid/report'}],uploadIds:['upload-one']})});
  saved=await get('pendingReports',owner,report.id);
  assert.equal(saved.status,'submitted');assert.equal(created,1);assert.equal(attached,1);
});
test('resumable transport skips acknowledged chunks and reuses deterministic attachment identity', async () => {
  const file=new File([new Uint8Array([1,2,3,4,5,6])],'test.webm',{type:'audio/webm'}), paths=[],ids=[];
  const transport=reportTransport({authorization:'ReportSync test',fetcher:async(url,request)=>{
    paths.push(`${request.method} ${url}`);
    let body={};
    if(url==='/api/uploads'){ids.push(JSON.parse(request.body).fileId);body={id:'upload-test',partSize:3,parts:2};}
    else if(url.endsWith('/complete')) body={receipt:{url:'https://example.invalid/media'}};
    else if(request.method==='GET')body={received:[0]};
    return new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}});
  }});
  for(let repeat=0;repeat<2;repeat++)await transport.upload([file],{reportId:'12345678-1234-4123-a123-123456789012'});
  assert.equal(ids[0],ids[1]);assert.equal(paths.some(path=>path.endsWith('/parts/0')),false);assert.equal(paths.filter(path=>path.endsWith('/parts/1')).length,2);
});
test('service worker submits with report-only grant and ignores expired authorization', async () => {
  const owner='background-test';
  await enqueueReport(owner,{title:'Background report',category:'hazard',lat:0,lng:0});
  await put('userPreferences','system','background-owner',{value:owner});
  await put('userPreferences',owner,'background-grant',{token:'scoped-only',base:'https://example.invalid',expiresAt:Date.now()+60000});
  const original=globalThis.fetch;let calls=0;
  globalThis.fetch=async(url,request)=>{calls++;assert.equal(request.headers.Authorization,'ReportSync scoped-only');assert.ok(url.endsWith('/api/incidents'));return new Response(JSON.stringify({incident:{id:'background-ack'}}),{status:200});};
  try{
    await synchronizeBackgroundReports();assert.equal(calls,1);assert.equal((await list('pendingReports',owner))[0].status,'submitted');
    await enqueueReport(owner,{title:'Expired grant report',category:'hazard',lat:0,lng:0});
    await put('userPreferences',owner,'background-grant',{token:'expired',base:'https://example.invalid',expiresAt:Date.now()-1});
    await synchronizeBackgroundReports();assert.equal(calls,1);
  }finally{globalThis.fetch=original;}
});
test('push and foreground warnings share cooldown; wrong account and failed display do not suppress alerts', async () => {
  const owner='alert-test';await put('userPreferences','system','active-owner',{value:owner});let shown=0;
  await claimAlert(owner,'same-incident','foreground');
  await displayPush({owner,id:'same-incident'},async()=>shown++);assert.equal(shown,0);
  await displayPush({owner:'other-account',id:'private-old-account'},async()=>shown++);assert.equal(shown,0);
  await displayPush({owner,id:'new-incident'},async()=>shown++);assert.equal(shown,1);
  assert.equal(await claimAlert(owner,'new-incident','foreground'),null);
  await assert.rejects(displayPush({owner,id:'display-error'},async()=>{throw new Error('Permission denied');}));
  assert.ok(await claimAlert(owner,'display-error','foreground'));
});
test('danger-zone warnings fire on entry, stay quiet inside and re-arm only after a clear exit', async () => {
  const { markZoneExited } = await import('../src/services/offline/alertReceipts.js');
  const { geofence, geofenceExited } = await import('../src/domain/safety.js');
  const owner = 'zone-test', start = Date.now();
  const incident = { id: 'zone-1', lat: 25.43, lng: 81.77, severity: 4, isActive: true, activeUntil: new Date(start + 3600000).toISOString() };
  const at = (metres, time) => ({ lat: 25.43 + metres / 111320, lng: 81.77, accuracy: 10, timestamp: time });
  // Approaching from 2 km: no warning yet; entering at 300 m: warned once.
  assert.equal(geofence(incident, at(2000, start), start), null);
  assert.ok(geofence(incident, at(300, start), start));
  assert.ok(await claimAlert(owner, 'zone-1', 'foreground', start, { zone: true }));
  // Staying inside well past the cooldown: no repeated warning.
  assert.equal(await claimAlert(owner, 'zone-1', 'foreground', start + 20 * 60000, { zone: true }), null);
  // Jitter just past the boundary is not an exit; a clear move away is.
  assert.equal(geofenceExited(incident, at(830, start + 21 * 60000), start + 21 * 60000), false);
  assert.equal(geofenceExited(incident, at(1200, start + 21 * 60000), start + 21 * 60000), true);
  await markZoneExited(owner, 'zone-1');
  // Re-entering after the exit warns again.
  assert.ok(await claimAlert(owner, 'zone-1', 'foreground', start + 25 * 60000, { zone: true }));
  // An expired incident counts as exited and never warns.
  const expired = { ...incident, activeUntil: new Date(start - 1000).toISOString() };
  assert.equal(geofence(expired, at(100, start), start), null);
  assert.equal(geofenceExited(expired, at(100, start), start), true);
});
