import {exactIconRoute} from "./fabhub-icon-route.mjs";
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
const mobile=process.env.SOP_DEVICE==='mobile',dir=process.env.SOP_CAPTURE_DIR;
const app=readFileSync(fileURLToPath(new URL('../site/index.html',import.meta.url)));
const hash=b=>createHash('sha256').update(b).digest('hex');
const headers=['單位','課別','工號','姓名','備註','本期領取','上期繳回','單月份條碼','雙月份條碼'];
const server=createServer((q,r)=>q.method==='GET'&&q.url==='/'?r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(app):r.writeHead(404).end());
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port+'/';
const images=[],errors=[],external=[];let browser;
async function frame(page,name,locator,label,{textOnly=false}={}){
 await locator.scrollIntoViewIfNeeded({timeout:4000});
 const rect=await locator.evaluate((e,textOnly)=>{
  let r=e.getBoundingClientRect();
  if(textOnly){const range=document.createRange();range.selectNodeContents(e);r=range.getBoundingClientRect();}
  const w=innerWidth,h=innerHeight;
  if(r.width<8||r.height<8||r.left<2||r.top<2||r.right>w-2||r.bottom>h-2)throw Error('public-template action not fully visible');
  const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(hit!==e&&!e.contains(hit))throw Error('public-template action covered');
  const mark=document.createElement('div');mark.id='public-template-red-frame';mark.setAttribute('aria-hidden','true');
  Object.assign(mark.style,{position:'fixed',left:r.x-2+'px',top:r.y-2+'px',width:r.width+4+'px',height:r.height+4+'px',boxSizing:'border-box',border:'3px solid #d40000',borderRadius:'3px',pointerEvents:'none',zIndex:'2147483647'});document.body.append(mark);
  return {x:r.x,y:r.y,width:r.width,height:r.height};
 },textOnly);
 let b;try{b=await page.screenshot({animations:'disabled',scale:'css'});}finally{await page.locator('#public-template-red-frame').evaluate(x=>x.remove());}
 assert.equal(await page.locator('#public-template-red-frame').count(),0);
 const filename=(mobile?'mobile-':'')+name,entry={name:filename,sha256:hash(b),width:b.readUInt32BE(16),height:b.readUInt32BE(20),label,rect};
 if(dir){mkdirSync(dir,{recursive:true});writeFileSync(resolve(dir,filename),b);}
 images.push(entry);
}
try{
 browser=await (mobile?webkit:chromium).launch({headless:true});
 const context=await browser.newContext({...mobile?devices['iPhone 13']:{viewport:{width:1280,height:1000}},locale:'zh-TW',serviceWorkers:'block'});
 await context.route('**/*',route=>{const u=route.request().url();if(u===base||u.startsWith('blob:')||u.startsWith('data:'))return route.continue();const local=exactIconRoute(route,base);if(local)return local;external.push('external');return route.abort();});
 const page=await context.newPage();page.on('pageerror',()=>errors.push('pageerror'));await page.goto(base);
 assert.equal(await page.locator('#rosterPreview tbody tr').count(),0);
 const bytes=Buffer.from(await page.evaluate(async h=>{const wb=new ExcelJS.Workbook();wb.addWorksheet('名單欄位').addRow(h);return Array.from(new Uint8Array(await wb.xlsx.writeBuffer()));},headers));
 // Existing public app's exact recommended/schema columns only. No row values, people, IDs or invented records.
 await page.locator('#fileInput').setInputFiles({name:'名單欄位.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:bytes});
 await page.locator('#mappingSelectors').waitFor({state:'visible'});
 assert.equal(await page.locator('#rosterPreview tbody tr').count(),0);
 assert.equal(await page.locator('#rosterPreview thead th').count(),headers.length);
 assert.deepEqual(await page.locator('#rosterPreview thead th').allTextContents().then(a=>a.map(x=>x.replace(/^\d+\.\s*/,''))),headers);
 await frame(page,'02-mapping.png',page.locator('#mappingSelectors'),'公開欄位表頭、零人員');
 const current=page.locator('input[name="currentType"][value="single"]');await current.check();
 await frame(page,'03-month.png',current.locator('..'),'本期發放臂章種類');
 const issue=page.locator('input[name="scanMode"][value="issue"]');await issue.check();
 await frame(page,'04-issue.png',issue.locator('..'),'發放模式');
 await frame(page,'05-process.png',page.locator('#processScanBtn'),'處理掃描；尚未輸入條碼');
 await frame(page,'06-result-location.png',page.locator('#lastMessage'),'載入名單欄位後的結果提示位置',{textOnly:true});
 const logHeading=page.locator('.card').filter({has:page.locator('#logTable')}).locator('.section-title');
 await frame(page,'06-log-location.png',logHeading,'掃描紀錄位置（零筆）',{textOnly:true});
 await frame(page,'09-edit.png',page.locator('#rosterPreview thead th').filter({hasText:'單月份條碼'}),'條碼欄位；載入實際名單後才能編輯',{textOnly:true});
 await frame(page,'09-edit-note.png',page.locator('#rosterPreview thead th').filter({hasText:'備註'}),'備註欄位；載入實際名單後才能編輯',{textOnly:true});
 const ret=page.locator('input[name="scanMode"][value="return"]');await ret.check();
 await frame(page,'12-return-mode.png',ret.locator('..'),'繳回模式');
 await frame(page,'14-summary.png',page.locator('#summaryPills'),'名單狀態總覽（零人員、無掃描）');
 const dashHeading=page.locator('.section-title').filter({hasText:/^6\. 單位進度看板 \(Dashboard\)$/u});
 await frame(page,'14-dashboard.png',dashHeading,'單位進度看板；尚無資料',{textOnly:true});
 await frame(page,'15-export.png',page.locator('#exportAllBtn'),'匯出完整結果入口，尚無可匯出人員');
 await frame(page,'17-handoff-import.png',page.locator('.roster-import-state'),'匯入既有 JSON 交接檔入口，未選檔');
 await frame(page,'18-handoff-export.png',page.locator('#exportStateBtn'),'匯出 JSON 交接檔入口，零人員');
 await frame(page,'19-quick-note.png',page.locator('.quick-note-btn').first().locator('..'),'快速備註組，只有已成功掃描的人員才能使用');
 await frame(page,'20-reset.png',page.locator('#resetBtn'),'清除所有掃描紀錄與狀態入口，未按下');
 await frame(page,'21-status-filter.png',page.locator('.status-filter-controls'),'名單篩選及搜尋組，零人員');
 assert.equal(await page.locator('#rosterPreview tbody tr').count(),0);assert.equal(await page.locator('#logTable tbody tr').count(),0);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
 const receipt={schema:'radiation-public-schema-capture-v1',appSha256:hash(app),headers,recordCount:0,scanCount:0,publicHeaderOnly:true,device:mobile?'iPhone 13 WebKit':'desktop Chromium',externalRequestsAllowed:false,images};
 if(dir)writeFileSync(resolve(dir,'public-template-capture.json'),JSON.stringify(receipt,null,2)+'\n');
 console.log('Actual current app, exact public roster column structure, no records/scan, contextual figures:',images.length);
 await context.close();
}finally{await browser?.close();await new Promise(r=>server.close(r));}
