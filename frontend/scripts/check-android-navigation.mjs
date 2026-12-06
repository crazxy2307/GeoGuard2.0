// The isolated USB fixture only; no real account, incident or provider operations.
import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const browser=await chromium.connectOverCDP('http://127.0.0.1:9223');
let page;
for(let attempt=0;attempt<20&&!page;attempt++){page=browser.contexts().flatMap(context=>context.pages()).find(page=>page.url().startsWith('http://localhost:4175/'));if(!page)await new Promise(resolve=>setTimeout(resolve,250));}
if(!page){await browser.close();throw new Error('Open the isolated USB preview in Chrome first.');}
const output=new URL('../../docs/navigation-evidence/',import.meta.url);await mkdir(output,{recursive:true});
const results={date:'2026-12-06',conditions:'Physical Android Chrome, isolated fixture origin and synthetic location. No real account, report submission, location sharing or dispatch. Serial and precise location omitted.',checks:[]};
try {
 await page.bringToFront();
 await page.addInitScript(()=>{
  const position=()=>({coords:{latitude:0,longitude:0,accuracy:20},timestamp:Date.now()});
  navigator.geolocation.getCurrentPosition=callback=>callback(position());navigator.geolocation.watchPosition=callback=>{callback(position());return 1;};navigator.geolocation.clearWatch=()=>{};
 });
 await page.evaluate(()=>localStorage.setItem('geoguard-store',JSON.stringify({state:{user:{id:'user-a',name:'Test author'},token:'mock-only',isAuthenticated:true,theme:'dark'},version:0})));
 await page.reload();await page.bringToFront();await page.getByRole('button',{name:'Menu',exact:true}).click();
 await page.getByRole('button',{name:'Open settings',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Settings',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Menu',exact:true}).click();
 results.checks.push({name:'main header remains clickable with a section open',pass:true});
 await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('button',{name:'Routes',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Smart Routing',exact:true})).toBeVisible();
 results.checks.push({name:'bottom navigation switches directly into routes',pass:true});
 await page.getByRole('button',{name:'Open report form',exact:true}).click();
 const category=page.getByRole('button',{name:/Hazard/});if(await category.count())await category.click();
 await page.getByLabel('Report title').fill('Navigation check draft');
 await page.getByRole('button',{name:'Open settings',exact:true}).click();
 await page.getByRole('button',{name:'Open report form',exact:true}).click();
 await expect(page.getByLabel('Report title')).toHaveValue('Navigation check draft');
 results.checks.push({name:'report text survives switching sections',pass:true});
 await page.getByRole('button',{name:'Open safety tools',exact:true}).click();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 for(const theme of ['light','dark']) {
  await page.getByRole('combobox',{name:'Appearance',exact:true}).selectOption(theme);
  await expect(page.locator('.app-drawer[aria-hidden="false"]')).toHaveCSS('background-color',theme==='light'?'rgb(255, 255, 255)':'rgb(17, 24, 39)');
  await page.screenshot({path:new URL(`android-${theme}.png`,output).pathname});
 }
 results.checks.push({name:'opaque sliding drawer in both themes',pass:true});
 await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('button',{name:'Map',exact:true}).click();
 await expect(page.locator('.app-drawer')).toHaveCount(0);
 results.checks.push({name:'Map returns to an unobstructed workspace',pass:true});
 results.overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);if(results.overflow)throw new Error('Horizontal page overflow.');
}catch(error){results.error=error.message;process.exitCode=1;}
finally {await writeFile(new URL('android-checks.json',output),JSON.stringify(results,null,2)+'\n');await page.close();await browser.close();}
console.log(JSON.stringify(results));
