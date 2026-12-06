// Read and exercise only the dedicated test origin opened via adb. No personal tabs or live database.
import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const browser=await chromium.connectOverCDP('http://127.0.0.1:9223');
const page=browser.contexts().flatMap(context=>context.pages()).find(page=>page.url().startsWith('http://localhost:4175/'));
if(!page)throw new Error('Open the isolated http://localhost:4175 preview on the connected phone first.');
const output=new URL('../../docs/android-evidence/',import.meta.url);await mkdir(output,{recursive:true});
const results={date:'2026-12-05',conditions:'Physical Android Chrome through USB localhost forwarding. Synthetic loopback API, no live database, no Mapbox token, no SMS/voice/push dispatch.',checks:[]};
const record=(name,result)=>results.checks.push({name,...result});
try {
 await page.addInitScript(()=>{
  document.addEventListener('DOMContentLoaded',()=>{const banner=document.createElement('div');banner.textContent='ISOLATED TEST PREVIEW — fixture data';banner.style='position:fixed;top:0;left:0;right:0;background:#ffd26b;color:#111;text-align:center;font:12px sans-serif;z-index:9999;pointer-events:none';document.body.append(banner);});
 });
 await page.evaluate(()=>localStorage.setItem('geoguard-store',JSON.stringify({state:{user:{id:'user-a',name:'Test author'},token:'mock-only',isAuthenticated:true,emergencyContacts:[],theme:'dark'},version:0})));
 await page.reload();await expect(page.getByRole('button',{name:'Offline & safety',exact:true})).toBeVisible();
 record('device viewport and secure context',await page.evaluate(()=>({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,secure:isSecureContext,overflow:document.documentElement.scrollWidth>innerWidth,userAgent:navigator.userAgent})));
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller),{timeout:30000}).toBe(true);
 record('active service worker controls phone page',{pass:true});
 await page.screenshot({path:new URL('map.png',output).pathname});
 await page.getByRole('button',{name:'SOS',exact:true}).click();await expect(page.getByText('Awaiting your confirmation')).toBeVisible();
 await page.screenshot({path:new URL('emergency-confirmation.png',output).pathname});
 await page.getByRole('button',{name:'Close emergency panel'}).click();record('SOS opens confirmation and cancels without dispatch',{pass:true});
 await page.getByRole('button',{name:'Offline & safety',exact:true}).click();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.getByLabel('Manual latitude').fill('0');await page.getByLabel('Manual longitude').fill('0');
 await page.getByRole('button',{name:'Use manual position'}).click();await expect(page.getByText('Manual position selected, accuracy unknown.')).toBeVisible();
 record('manual fallback accepts zero coordinates and labels accuracy unknown',{pass:true});
 await page.getByLabel('Essential workflow language').selectOption('hi');await expect(page.getByRole('heading',{name:'ऑफ़लाइन और सुरक्षा'})).toBeVisible();
 await page.screenshot({path:new URL('hindi-settings.png',output).pathname});
 await page.getByRole('combobox').filter({has:page.locator('option[value="hi"]')}).selectOption('en');
 await page.getByRole('button',{name:'Close',exact:true}).click();record('Hindi essential settings switch on device',{pass:true});
 record('browser location state',await page.evaluate(()=>{const data=JSON.parse(localStorage.getItem('geoguard-safety')||'{}');return {note:'Precise coordinates intentionally not captured. Physical GPS accuracy/background behavior require user observation.',storedLocale:data.state?.locale};}));
} catch(error) {results.error=error.message;process.exitCode=1;} finally {await writeFile(new URL('checks.json',output),JSON.stringify(results,null,2)+'\n');await browser.close();}
console.log(JSON.stringify(results));
