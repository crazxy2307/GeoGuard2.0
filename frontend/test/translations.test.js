import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hindi, translate } from '../src/domain/messages.js';
import { categorySuggestion, duplicateSuggestions } from '../src/domain/reportSuggestions.js';
const surfaces = ['components/safety/SafetyTools.jsx','components/safety/JourneyCheckIn.jsx','components/safety/EmergencyDialog.jsx','components/safety/LocalMediaInput.jsx','components/safety/CameraCapture.jsx','components/safety/PhotoRedaction.jsx','components/map/OfflineMapView.jsx','components/mobile/NearbySheet.jsx','features/incidents/ReportPanel.jsx'];
test('essential workflow literal messages have Hindi catalog entries', () => {
 const missing = new Set();
 for (const path of surfaces) {
  const text=readFileSync(new URL(`../src/${path}`,import.meta.url),'utf8');
  for (const match of text.matchAll(/\bt\((['"])(.*?)\1\)/g)) if(!hindi[match[2]]) missing.add(match[2]);
 }
 assert.deepEqual([...missing], []);
 assert.equal(translate('en','Confirm emergency request'),'Confirm emergency request');
 assert.match(translate('hi','No server acknowledgment. Delivery is unknown. Retry with the same request ID or call a trusted contact.'),/पुष्टि|स्वीकृति/);
 assert.equal(translate('hi','Unrecognized server error'),'Unrecognized server error');
});
test('category suggestions are optional, reject ambiguous keywords and match Hindi',()=>{
 assert.equal(categorySuggestion('सड़क पर आग और धुआँ')?.category,'fire');
 assert.equal(categorySuggestion('Fire after collision'),null);
 assert.equal(categorySuggestion('Just checking'),null);
});
test('duplicate hints compare observation times, require distance/category and remain bounded',()=>{
 const now=Date.now(), observed=new Date(now-24*3600000).toISOString();
 const draft={lat:0,lng:0,title:'Fallen tree blocking road',category:'hazard',reportedAt:observed};
 const row={...draft,id:'same',createdAt:new Date(now).toISOString(),activeUntil:new Date(now+3600000).toISOString(),isActive:true};
 const records=[row,{...row,id:'different-time',reportedAt:new Date(now).toISOString()},{...row,id:'different-category',category:'fire'},{...row,id:'far',lat:1},{...row,id:'expired',activeUntil:new Date(now-1).toISOString()}];
 assert.deepEqual(duplicateSuggestions(draft,records,now).map(r=>r.incident.id),['same']);
 assert.equal(duplicateSuggestions(draft,Array.from({length:9},(_,i)=>({...row,id:String(i)})),now).length,3);
});
