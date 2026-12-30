import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
const {webkit,chromium,devices}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const iphone=devices['iPhone 13'];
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
 const num=name.match(/^([0-9]+)/)?.[1]||'';
 const rect=await mark.evaluate(e=>{
  const w=innerWidth,h=innerHeight;let r=e.getBoundingClientRect();
  // Wrapped horizontally scrolling tables: annotate the exact visible actual
  // text span, not a background cell whose right edge is outside this frame.
  if(e.tagName==='TD'){const range=document.createRange();range.selectNodeContents(e);r=range.getBoundingClientRect();}
  if(r.width<=0||r.height<=0||r.left<2||r.right>w-2||r.top<2||r.bottom>h-2)throw Error('mobile exact marked control is not fully in actual viewport');
  const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(hit!==e&&!e.contains(hit))throw Error('mobile exact marked control is covered');
  const frame=document.createElement('div');frame.id='sop-mobile-frame';frame.setAttribute('aria-hidden','true');
  Object.assign(frame.style,{position:'fixed',left:(r.x-2)+'px',top:(r.y-2)+'px',width:(r.width+4)+'px',height:(r.height+4)+'px',boxSizing:'border-box',border:'3px solid #d40000',borderRadius:'3px',pointerEvents:'none',zIndex:2147483647});document.body.append(frame);
  // Guide already prints the step number outside this single-control view.
  return {x:r.x,y:r.y,width:r.width,height:r.height,viewportWidth:w,viewportHeight:h};
 });
 assert.equal(rect.viewportWidth,iphone.viewport.width);
 let b;try{b=await page.screenshot({animations:'disabled',timeout:3500,scale:'css'});}finally{await page.locator('#sop-mobile-frame').evaluate(e=>e.remove());}
 mkdirSync(captureDir,{recursive:true});const filename='mobile-'+name;writeFileSync(resolve(captureDir,filename),b);
 captures.push({name:filename,step:num,sha256:hash(b),width:b.readUInt32BE(16),height:b.readUInt32BE(20),selector:typeof target==='string'?target:'exact mobile control',rect});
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
 await page.locator('#processScanBtn').tap();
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
async function responsiveMatrix(existing){
 for(const [engine,launcher,device] of [['webkit',null,'iPhone 13'],['chromium',chromium,'Pixel 7']]){
  const br=launcher?await launcher.launch({headless:true}):existing;
  try{for(const width of [320,375,390,430]){
   const c=await br.newContext({...devices[device],viewport:{width,height:720},serviceWorkers:'block'});
   c.setDefaultTimeout(6000);await setup(c);
   try{
    const p=await c.newPage();attach(p);await p.goto(base+'/app/');await importRoster(p);
    assert.equal(await p.evaluate(()=>innerWidth),width);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'actual app horizontal overflow at '+engine+' '+width);
    await p.locator('input[name="currentType"][value="single"]').check();
    await p.locator('input[name="scanMode"][value="issue"]').check();
    await p.locator('#operatorInput').fill('教學班別');
    await scan(p,'TEACH-S-A','已記錄為發放');assert.equal(await p.locator('#sumIssue').innerText(),'1');
    await p.locator('input[name="scanMode"][value="return"]').check();
    await scan(p,'TEACH-D-A','已記錄為繳回');assert.equal(await p.locator('#sumReturn').innerText(),'1');
    assert.equal(await p.locator('#sumCompleted').innerText(),'1');
    const host='https://guide.test/';
    await p.route(host+'**',r=>{const name=r.request().url().slice(host.length);if(name==='')return r.fulfill({contentType:'text/html',body:readFileSync(resolve(site,'sop/index.html'))});if(name==='guide.css'||name==='guide.js')return r.fulfill({contentType:name==='guide.css'?'text/css; charset=utf-8':'text/javascript; charset=utf-8',body:readFileSync(resolve(site,'sop',name))});if(/^native-picker-assets\/radiation-native-(?:roster|state)-(?:open|selected)\.png$/.test(name)||/^images\/(mobile-)?[0-9][0-9]-[a-z-]+\.png$/.test(name)||/^original\/(07_department_bag_sorting|11_cabinet_exchange_flow|14_status_summary)\.png$/.test(name))return r.fulfill({contentType:'image/png',body:readFileSync(resolve(site,'sop',name))});return r.abort();});
    await p.goto(host);await p.waitForFunction(()=>[...document.images].every(i=>i.complete&&i.naturalWidth>0));
    for(const label of ['電腦操作','手機操作']){assert.equal(await p.locator('.view-label').filter({hasText:label}).count(),18);assert.equal(await p.locator('#sop-intent-appendix .view-label').filter({hasText:label}).count(),5);assert.equal(await p.locator('.step .view-label').filter({hasText:label}).count(),13);}
    const guideGeometry=await p.evaluate(()=>{const d=document.documentElement,w=innerWidth,images=[...document.querySelectorAll('.device-screens img')],rect=e=>e.getBoundingClientRect(),flow=[...document.querySelectorAll('.original-flow-mobile')];return {originalImages:document.querySelectorAll('.step .device-screens img').length,optionalImages:document.querySelectorAll('#sop-intent-appendix .device-screens img').length,ok:d.scrollWidth<=w+2&&images.length===36&&document.querySelectorAll('.step .device-screens img').length===26&&document.querySelectorAll('#sop-intent-appendix .device-screens img').length===10&&images.every(i=>rect(i).width>0&&rect(i).width<=w)&&flow.length===2&&flow.every(x=>rect(x).width>0&&rect(x).width<=w)&&[...document.querySelectorAll('.original-flow-image')].every(i=>i.naturalWidth>0&&rect(i).width===0),w,scroll:d.scrollWidth,stylesheet:!!document.querySelector('link[rel=stylesheet]')?.sheet,oversize:[...document.querySelectorAll('main,section,.step-grid,.device-screens,.fig,.original-flow,.original-copy,.copy-stage,.copy-mobile,.copy-range,img')].filter(e=>{const b=rect(e);return b.width>0&&(b.width>w||b.right>w+2)}).slice(0,8).map(e=>({tag:e.tagName,id:e.id,className:e.className,width:Math.round(rect(e).width),right:Math.round(rect(e).right)}))};});
    assert(guideGeometry.ok,'guide horizontal overflow at '+engine+' '+width+' '+JSON.stringify(guideGeometry));
    console.log('PASS actual '+engine+' '+width+' roster, issue/return, and guide');
   }finally{await c.close();}
  }}finally{if(launcher)await br.close();}
 }
 assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
}
try{
 browser=await webkit.launch({headless:true});
 const context=await browser.newContext({...iphone,acceptDownloads:true,locale:'zh-TW',serviceWorkers:'block'});
 context.setDefaultTimeout(6000);
 await setup(context);
 const page=await context.newPage();attach(page);
 await page.goto(base+'/app/');
 await page.locator('#fileInput').waitFor({state:'visible'});
 await image(page,'01-import.png',page.locator('#fileInput').locator('..'),'#fileInput');
 await importRoster(page);
 assert.equal(await page.evaluate(()=>window.innerWidth),iphone.viewport.width,'actual iPhone layout viewport');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'page must not overflow horizontally; tables scroll inside wrappers');
 await image(page,'02-mapping.png','#mappingSelectors');
 const current=page.locator('input[name="currentType"][value="single"]');
 await current.check();
 await image(page,'03-month.png',current.locator('../..'),current.locator('..'));
 const issue=page.locator('input[name="scanMode"][value="issue"]');await issue.check();
 await image(page,'04-issue.png',issue.locator('../..'),issue.locator('..'));
 await page.locator('#operatorInput').fill('教學班別');
 await page.locator('#barcodeInput').fill('TEACH-S-A');
 await image(page,'05-process.png',page.locator('#processScanBtn').locator('..'),'#processScanBtn');
 await scan(page,'TEACH-S-A','已記錄為發放');assert.equal(await page.locator('#sumIssue').innerText(),'1');
 await image(page,'06-issue-message.png','.scan-section','#lastMessage');
 await image(page,'06-issue-log.png','#logTable','#logTable tbody tr:first-child td:nth-child(11)');
 await scan(page,'TEACH-S-A','重複掃描');assert.equal(await page.locator('#sumIssue').innerText(),'1');
 await scan(page,'TEACH-S-C','已作廢/停用');assert.equal(await page.locator('#sumIssue').innerText(),'1');
 await scan(page,'TEACH-S-D','已作廢/停用');assert.equal(await page.locator('#sumIssue').innerText(),'1');
 await scan(page,'TEACH-S-B','名單中找不到');assert.equal(await page.locator('#sumIssue').innerText(),'1');
 await image(page,'08-unknown.png','.scan-section','#lastMessage');
 const rowB=page.locator('#rosterPreview tbody tr').filter({hasText:'教學人員乙'});assert.equal(await rowB.count(),1);
 promptQueue.push('TEACH-S-B');
 await rowB.locator('td').nth(7).tap();
 await page.waitForFunction(()=>[...document.querySelectorAll('#rosterPreview tbody tr')].some(r=>r.innerText.includes('教學人員乙')&&r.cells[7].textContent==='TEACH-S-B'));
 promptQueue.push('本月新增');
 await rowB.locator('td').nth(4).tap();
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
 await image(page,'14-summary.png','#summaryPills');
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
 assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);assert.deepEqual(promptQueue,[]);
 await context.close();
 const offline=await browser.newContext({...iphone,serviceWorkers:'block'});
 offline.setDefaultTimeout(6000);
 const offlinePage=await offline.newPage();attach(offlinePage);
 // Linux WebKit cannot navigate file:// with offline mode. Load the same self-contained HTML, then prove all work stays local after network disconnect.
 await offlinePage.goto(base+'/app/');await importRoster(offlinePage);await offline.setOffline(true);
 await scan(offlinePage,'TEACH-S-A','已記錄為發放');assert.equal(await offlinePage.locator('#sumIssue').innerText(),'1');
 await offline.close();
 assert.deepEqual(errors,[]);
 if(!captureDir)await responsiveMatrix(browser);
 if(captureDir){
  writeFileSync(resolve(captureDir,'mobile-capture.json'),JSON.stringify({schema:'radiation-armband-iphone-webkit-capture-v1',device:'iPhone 13 WebKit device emulation (not physical iPhone screenshot)',viewport:iphone.viewport,appSha256:hash(app),syntheticOnly:true,externalRequestsAllowed:false,images:captures,enabled:2,issued:2,returned:2,completed:2,excluded:2,downloadSheets:output.sheets,logRows:output.logRows,handoffRestored:true,offlineScanAfterImport:true,offlineImportAndScan:false,offlineMode:'loaded exact single HTML and imported synthetic roster, then WebKit context offline for scan',offlineFileOpenProof:false,pageErrors:0},null,2)+'\n');
 }
 console.log('Actual iPhone WebKit mobile viewport synthetic roster import, disabled rejection, duplicate, unknown/rescan, return, three-sheet export, JSON handoff and offline scan after import PASS');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
