import assert from 'node:assert/strict';
import {verifyExtraControls} from './extra-controls.mjs';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const site=fileURLToPath(new URL('../site/',import.meta.url));
const app=readFileSync(resolve(site,'index.html'));
const server=createServer((req,res)=>{
 const p=new URL(req.url,'http://127.0.0.1').pathname;
 if(p!=='/app/'&&p!=='/app/index.html'){res.writeHead(404);res.end();return;}
 res.setHeader('content-type','text/html; charset=utf-8');res.end(app);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const captureDir=process.env.SOP_CAPTURE_DIR;
const captures=[];
const hash=b=>createHash('sha256').update(b).digest('hex');
let browser;
const blocked=[],errors=[];
let promptQueue=[];
const syntheticRows=[
 ['教學單位一','教學課 A','DEMO-001','教學人員甲','','','','TEACH-S-A','TEACH-D-A'],
 ['教學單位一','教學課 A','DEMO-002','教學人員乙','','','','','TEACH-D-B'],
 ['教學單位二','教學課 B','DEMO-003','教學人員丙','本月停用','','','TEACH-S-C','TEACH-D-C'],
 ['教學單位二','教學課 B','DEMO-004','教學人員丁','','','','TEACH-S-D','TEACH-D-D']
];
async function image(page,name,loc,target=loc){
 if(!captureDir)return;
 const mark=typeof target==='string'?page.locator(target).first():target;
 await mark.scrollIntoViewIfNeeded({timeout:2500});
 const clip=await mark.evaluate((e,name)=>{
  let r=e.getBoundingClientRect();const vw=innerWidth,vh=innerHeight;
  if(e.id==='lastMessage'){
   const exact=name==='08-unknown.png'?'名單中找不到':'已記錄為發放',walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
   const matches=[];while(walker.nextNode()){const n=walker.currentNode,i=n.data.indexOf(exact);if(i>=0)matches.push([n,i]);}
   if(matches.length!==1)throw Error('exact result text not found');
   const range=document.createRange();range.setStart(matches[0][0],matches[0][1]);range.setEnd(matches[0][0],matches[0][1]+exact.length);r=range.getBoundingClientRect();
  }else if(r.width>454){const range=document.createRange();range.selectNodeContents(e);const label=range.getBoundingClientRect();if(label.width>0&&label.width<=454&&label.height>0)r=label;}
  const left=Math.max(3,r.left-3),top=Math.max(3,r.top-3),right=Math.min(vw-3,r.right+3),bottom=Math.min(vh-3,r.bottom+3);
  if(right-left<8||bottom-top<8||right-left>460)throw Error('exact desktop control viewport bounds');
  const marker=document.createElement('div');marker.id='sop-desktop-marker';marker.setAttribute('aria-hidden','true');
  Object.assign(marker.style,{position:'fixed',left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px',boxSizing:'border-box',border:'3px solid rgb(225,0,0)',borderRadius:'4px',pointerEvents:'none',zIndex:2147483647});document.body.append(marker);
  const width=Math.min(vw,Math.max(360,Math.ceil(right-left+42))),height=Math.min(vh,Math.max(210,Math.ceil(bottom-top+150)));
  const x=Math.max(0,Math.min(vw-width,Math.floor((left+right-width)/2))),y=Math.max(0,Math.min(vh-height,Math.floor((top+bottom-height)/2)));
  return {x,y,width,height};
 },name);
 let b;try{b=await page.screenshot({clip,animations:'disabled',timeout:3000,scale:'css'});}finally{await page.locator('#sop-desktop-marker').evaluate(e=>e.remove());}
 mkdirSync(captureDir,{recursive:true});writeFileSync(resolve(captureDir,name),b);
 captures.push({name,sha256:hash(b),width:b.readUInt32BE(16),height:b.readUInt32BE(20),selector:typeof target==='string'?target:'exact actual control parent'});
}
async function fixture(page){
 return Buffer.from(await page.evaluate(async rows=>{
 const wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('合成教學名單');
 ws.addRow(['單位','課別','工號','姓名','備註','本期領取','上期繳回','單月份條碼','雙月份條碼']);
 for(const row of rows)ws.addRow(row);
 ws.getRow(5).getCell(4).font={strike:true};
 return Array.from(new Uint8Array(await wb.xlsx.writeBuffer()));
 },syntheticRows));
}
async function importRoster(page){
 await page.locator('#fileInput').setInputFiles({name:'合成教學名單.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:await fixture(page)});
 await page.waitForFunction(()=>document.querySelectorAll('#rosterPreview tbody tr').length===4&&document.querySelector('#lastMessage').textContent==='名單已載入。');
 assert.equal(await page.locator('#sumEnabled').innerText(),'2','note-disabled and struck disabled rows must not count');
 assert.equal(await page.locator('#targetIssue').innerText(),'2');
 assert.equal(await page.locator('#targetReturn').innerText(),'2');
 assert.equal(await page.locator('#rosterPreview tbody tr.row-strike').count(),2);
 assert.equal(await page.locator('#colCurrentFlag').inputValue(),'5');
 assert.equal(await page.locator('#colPrevFlag').inputValue(),'6');
 assert.equal(await page.locator('#colSingleBarcode').inputValue(),'7');
 assert.equal(await page.locator('#colDoubleBarcode').inputValue(),'8');
}
async function scan(page,code,result){
 await page.locator('#barcodeInput').fill(code);
 await page.locator('#processScanBtn').click();
 await page.waitForFunction(([code,result])=>document.querySelector('#lastMessage').textContent.includes(code)&&document.querySelector('#lastMessage').textContent.includes(result),[code,result]);
}
async function download(page,id){
 const [d]=await Promise.all([page.waitForEvent('download'),page.locator(id).click()]);
 const bytes=readFileSync(await d.path());await d.delete();return {name:d.suggestedFilename(),bytes};
}
async function setup(context){
 await context.route('**/*',route=>{
  const u=route.request().url();if(!u.startsWith(base+'/')&&!u.startsWith('blob:')&&!u.startsWith('data:')){blocked.push('external');return route.abort();}
  return route.continue();
 });
}
function attach(page){
 page.on('pageerror',()=>errors.push('pageerror'));
 page.on('dialog',async d=>{if(d.type()==='prompt'){assert.ok(promptQueue.length,'unexpected prompt');await d.accept(promptQueue.shift());}else await d.accept();});
}
try{
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),...(process.env.SOP_TEMP_DIR?{downloadsPath:process.env.SOP_TEMP_DIR}:{})});
 const context=await browser.newContext({viewport:{width:1280,height:1000},acceptDownloads:true,locale:'zh-TW',serviceWorkers:'block'});
 context.setDefaultTimeout(6000);
 await setup(context);
 const page=await context.newPage();attach(page);
 await page.goto(base+'/app/');
 await page.locator('#fileInput').waitFor({state:'visible'});
 await image(page,'01-import.png',page.locator('#fileInput').locator('..'),'#fileInput');
 await importRoster(page);
 await image(page,'02-mapping.png','#mappingSelectors','#colCurrentFlag');
 const current=page.locator('input[name="currentType"][value="single"]');
 await current.check();
 await image(page,'03-month.png',current.locator('../..'),current.locator('..'));
 const issue=page.locator('input[name="scanMode"][value="issue"]');await issue.check();
 await image(page,'04-issue.png',issue.locator('../..'),issue.locator('..'));
 await page.locator('#operatorInput').fill('教學班別');
 await page.locator('#barcodeInput').fill('TEACH-S-A');
 await image(page,'05-process.png',page.locator('#processScanBtn').locator('..'),'#processScanBtn');
 await scan(page,'TEACH-S-A','已記錄為發放');assert.equal(await page.locator('#sumIssue').innerText(),'1');
 await image(page,'06-issue-log.png','#logTable','#logTable tbody tr:first-child td:nth-child(11)');
 await scan(page,'TEACH-S-A','重複掃描');assert.equal(await page.locator('#sumIssue').innerText(),'1');
 await scan(page,'TEACH-S-C','已作廢/停用');assert.equal(await page.locator('#sumIssue').innerText(),'1');
 await scan(page,'TEACH-S-D','已作廢/停用');assert.equal(await page.locator('#sumIssue').innerText(),'1');
 await scan(page,'TEACH-S-B','名單中找不到');assert.equal(await page.locator('#sumIssue').innerText(),'1');
 await image(page,'08-unknown.png','.scan-section','#lastMessage');
 const rowB=page.locator('#rosterPreview tbody tr').filter({hasText:'教學人員乙'});assert.equal(await rowB.count(),1);
 promptQueue.push('TEACH-S-B');
 await rowB.locator('td').nth(7).click();
 await page.waitForFunction(()=>[...document.querySelectorAll('#rosterPreview tbody tr')].some(r=>r.innerText.includes('教學人員乙')&&r.cells[7].textContent==='TEACH-S-B'));
 promptQueue.push('本月新增');
 await rowB.locator('td').nth(4).click();
 await page.waitForFunction(()=>[...document.querySelectorAll('#rosterPreview tbody tr')].some(r=>r.innerText.includes('教學人員乙')&&r.innerText.includes('本月新增')&&r.innerText.includes('TEACH-S-B')));
 await image(page,'09-edit.png','#rosterPreview',rowB.locator('td').nth(7));
 await image(page,'09-edit-note.png','#rosterPreview',rowB.locator('td').nth(4));
 await scan(page,'TEACH-S-B','已記錄為發放');assert.equal(await page.locator('#sumIssue').innerText(),'2');
 await image(page,'10-rescan.png','.scan-section','#lastMessage');
 const ret=page.locator('input[name="scanMode"][value="return"]');await ret.check();
 await image(page,'12-return-mode.png',ret.locator('../..'),ret.locator('..'));
 await scan(page,'TEACH-D-A','已記錄為繳回');assert.equal(await page.locator('#sumReturn').innerText(),'1');
 await image(page,'13-return-log.png','#logTable','#logTable tbody tr:first-child td:nth-child(11)');
 await scan(page,'TEACH-D-B','已記錄為繳回');assert.equal(await page.locator('#sumReturn').innerText(),'2');
 assert.equal(await page.locator('#sumCompleted').innerText(),'2');
 await image(page,'14-summary.png','#summaryPills','#sumCompleted');
 await image(page,'14-dashboard.png','#dashboardTable','#dashboardTable tbody tr:first-child td:nth-child(3)');
 await image(page,'15-export.png',page.locator('#exportAllBtn').locator('..'),'#exportAllBtn');
 const workbook=await download(page,'#exportAllBtn');
 assert.match(workbook.name,/\.xlsx$/);
 const output=await page.evaluate(async b=>{
  const wb=new ExcelJS.Workbook();await wb.xlsx.load(new Uint8Array(b));
  const roster=wb.getWorksheet('更新後名單'),dash=wb.getWorksheet('單位統計看板'),log=wb.getWorksheet('掃描紀錄');
  const val=(r,c)=>String(roster.getRow(r).getCell(c).value??'');
  return {sheets:wb.worksheets.map(x=>x.name),a:[val(2,6),val(2,7)],b:[val(3,5),val(3,6),val(3,7),val(3,8)],disabled:[val(4,6),val(4,7),val(5,6),val(5,7)],logRows:log?.rowCount,dashRows:dash?.rowCount};
 },Array.from(workbook.bytes));
 assert.deepEqual(output.sheets,['更新後名單','單位統計看板','掃描紀錄']);
 assert.deepEqual(output.a,['V','V']);assert.deepEqual(output.b,['本月新增','V','V','TEACH-S-B']);
 assert.deepEqual(output.disabled,['','','','']);assert.ok(output.logRows>=8&&output.dashRows>=8);
 const state=await download(page,'#exportStateBtn');assert.match(state.name,/\.json$/);const parsed=JSON.parse(state.bytes.toString());
 assert.equal(parsed.rows.length,4);assert.equal(parsed.rows[1][4],'本月新增');
 assert.equal(parsed.rows[1][7],'TEACH-S-B');
 assert.equal(parsed.rows[2][5],'');assert.equal(parsed.rows[3][5],'');
 const handoff=await context.newPage();attach(handoff);await handoff.goto(base+'/app/');
 await handoff.locator('#importStateInput').setInputFiles({name:'合成教學交接.json',mimeType:'application/json',buffer:state.bytes});
 await handoff.waitForFunction(()=>document.querySelectorAll('#rosterPreview tbody tr').length===4&&document.querySelector('#sumCompleted').textContent==='2');
 assert.equal(await handoff.locator('#sumEnabled').innerText(),'2');
 await verifyExtraControls(page,handoff,{device:'desktop',promptQueue,appSha256:hash(app)});
 assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);assert.deepEqual(promptQueue,[]);
 await context.close();
 const offline=await browser.newContext({offline:true,viewport:{width:1280,height:1000},serviceWorkers:'block'});
 offline.setDefaultTimeout(6000);
 const offlinePage=await offline.newPage();attach(offlinePage);
 await offlinePage.goto(pathToFileURL(resolve(site,'index.html')).href);await importRoster(offlinePage);
 await scan(offlinePage,'TEACH-S-A','已記錄為發放');assert.equal(await offlinePage.locator('#sumIssue').innerText(),'1');
 await offline.close();
 assert.deepEqual(errors,[]);
 if(captureDir){
  writeFileSync(resolve(captureDir,'capture.json'),JSON.stringify({schema:'radiation-armband-synthetic-capture-v1',appSha256:hash(app),syntheticOnly:true,externalRequestsAllowed:false,images:captures,enabled:2,issued:2,returned:2,completed:2,excluded:2,downloadSheets:output.sheets,logRows:output.logRows,handoffRestored:true,offlineImportAndScan:true,pageErrors:0},null,2)+'\n');
 }
 console.log('Actual hosted and offline synthetic roster import, disabled rejection, duplicate, unknown/rescan, return, three-sheet export, JSON handoff PASS');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
