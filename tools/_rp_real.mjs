import { chromium } from 'playwright-core';
import { createGameServer } from '../server/src/index.ts';
import { mkdirSync } from 'node:fs';
const SHELL='/home/2020royerj/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const OUT=process.argv[2]; const SCHEME=process.argv[3]||'dark'; mkdirSync(OUT,{recursive:true});
process.env.BOT_MIN_MS='500'; process.env.BOT_JITTER_MS='300'; process.env.CLAIM_MS='4000'; process.env.HAND_END_MS='99999';
const { server } = createGameServer(); await new Promise(r=>server.listen(0,r));
const base=`http://localhost:${server.address().port}`;
const browser=await chromium.launch({executablePath:SHELL});
const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,colorScheme:SCHEME,hasTouch:false});
const errors=[]; page.on('pageerror',e=>errors.push(String(e.message)));
await page.goto(`${base}/#rp${Math.random().toString(36).slice(2,6)}`,{waitUntil:'networkidle'});
await page.screenshot({path:`${OUT}/00-gate.png`});
await page.fill('input','Jack'); await page.click('button.primary');
await page.waitForSelector('.addbot'); await page.screenshot({path:`${OUT}/00-lobby-empty.png`});
for(let i=0;i<3;i++){await page.waitForSelector('.addbot');await page.click('.addbot');await page.waitForTimeout(80);}
await page.waitForSelector('button.big:not([disabled])'); await page.screenshot({path:`${OUT}/00-lobby-full.png`});
await page.click('button.big');
let n=0; const snap=async(t)=>{n++; await page.screenshot({path:`${OUT}/${String(n).padStart(3,'0')}-${t}.png`});};
for(let i=0;i<6;i++){await page.waitForTimeout(120); await snap('start');}
async function enableAutos(which){for(const c of await page.locator('.achip').all()){const l=(await c.innerText()).trim(); if(which.includes(l)&&!(await c.getAttribute('class'))?.split(/\s+/).includes('on')) await c.click({timeout:600}).catch(()=>{});}}
await enableAutos(['win','auto']);
const t0=Date.now(); let last=0, hands=0, seen={};
while(Date.now()-t0<150000 && n<140){
  await page.waitForTimeout(200);
  const info=await page.evaluate(()=>({claim:!!document.querySelector('.calls'),cut:!!document.querySelector('.cutin,.splash'),slip:!!document.querySelector('.slip'),win:!!document.querySelector('.hero, .winhand'),next:!!document.querySelector('button.next'),blocked:!!document.querySelector('.blocked'), riichiBtn: [...document.querySelectorAll('button')].some(b=>/Riichi/.test(b.innerText)&&!b.disabled)}));
  if(info.riichiBtn && !seen.r){ seen.r=1; await snap('riichi-offered'); const b=page.locator('button',{hasText:'Riichi'}).first(); await b.click().catch(()=>{}); await page.waitForTimeout(150); await snap('riichi-armed'); await page.waitForTimeout(400); await snap('riichi-armed2');}
  if(info.claim){ await snap('claim'); await page.waitForTimeout(500); await snap('claim-late'); const c=page.locator('.call:not(.pass)').first(); if(false){seen.c=1; await c.click().catch(()=>{}); for(let i=0;i<5;i++){await page.waitForTimeout(150); await snap('after-call');} } else await page.locator('.call.pass').click().catch(()=>{}); }
  if(info.cut||info.slip){ await snap('fx'); }
  if(info.blocked) await snap('blocked');
  if(info.win||info.next){ for(let i=0;i<8;i++){ await page.waitForTimeout(400); await snap('end'); } await page.locator('button.next').click().catch(()=>{}); hands++; for(let i=0;i<6;i++){await page.waitForTimeout(200); await snap('next-hand');} if(hands>=3) break; }
  if(Date.now()-last>3000){ last=Date.now(); await snap('tick'); }
  await enableAutos(['win','auto']);
}
console.log(JSON.stringify({errors,n,hands}));
await browser.close(); server.close(); process.exit(0);
