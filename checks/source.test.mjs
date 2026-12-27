import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const site=fileURLToPath(new URL('../site/',import.meta.url));
const read=p=>fs.readFileSync(path.join(site,p));
const app=read('index.html').toString(),sop=read('sop/index.html').toString();
const sha=b=>createHash('sha256').update(b).digest('hex');
test('standalone offline HTML has empty startup roster and manual handoff, no bundled sensitive data',()=>{
 assert.ok(app.length>1_000_000);
 assert.match(app,/let header = \[\];\s*let rows = \[\];/);
 assert.match(app,/let logData = \[\];/);
 assert.match(app,/function saveState\(\) \{ \/\* no-op \*\//);
 assert.doesNotMatch(app,/localStorage\.clear\s*\(/);
 assert.doesNotMatch(app,/<script[^>]+src\s*=/i);
 assert.doesNotMatch(app,/<link[^>]+href\s*=/i);
 assert.doesNotMatch(app,/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/);
 assert.doesNotMatch(app,/\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{30,})/);
 assert.doesNotMatch(app,/\bsk-(?:proj-)?[a-zA-Z0-9_-]{30,}/);
 assert.match(app,/<input type="file" id="fileInput" accept="\.csv, \.xlsx, \.xls"/);
 assert.match(app,/<input type="file" id="importStateInput" accept="\.json"/);
 assert.equal(fs.existsSync(path.join(site,'index.single.html')),false);
});
test('actual shared disabled-row classifier uses index and exact row identity, and all hot loops pass index',()=>{
 const m=app.match(/  function isRowDisabled\([^\n]*\) \{[\s\S]*?\n  \}\n/);assert.ok(m);
 const rows=[[''],['本月停用'],[''],['離職']],rowStyles=[{isStrike:false},{isStrike:false},{isStrike:true},{isStrike:false}];
 const c=vm.createContext({rows,rowStyles,colIdx:{note:0},getCell:(r,i)=>r[i]});
 vm.runInContext(m[0],c);
 assert.deepEqual(Array.from(vm.runInContext('[isRowDisabled(rows[0]),isRowDisabled(rows[1]),isRowDisabled(rows[2]),isRowDisabled(1),isRowDisabled(2),isRowDisabled(3)]',c)),[false,true,true,true,true,true]);
 assert.doesNotMatch(app,/isRowDisabled\(r\)/);
 assert.match(app,/if \(isRowDisabled\(foundIndex\)\) \{\s*lastScannedRowIndex = -1;/);
 const preview=app.match(/function renderHeaderAndPreview\(\)[\s\S]*?function buildColumnSelectors/)[0];
 assert.match(preview,/else if \(idx === colIdx.note\)[\s\S]*?handleEditRosterNote\(i, td\)/,'upper preview must allow the SOP note edit');
});
test('all twelve SOP steps retained; actual screenshot evidence from synthetic roster only',()=>{
 const r=JSON.parse(read('sop/images/capture.json'));
 // Desktop screenshots remain exact for desktop-only rendering: reconstruct the previous app by removing only the isolated phone viewport/stylesheet and marker classes.
 const desktop=app.replace('<meta name="viewport" content="width=device-width,initial-scale=1" />\n','')
  .replace(' class="roster-import-row"','').replace(' class="roster-import-state"','').replace(' class="scan-mode-row"','').replace(' class="status-filter-controls"','')
  .replace(/  \/\* Mobile controls wrap without compressing or clipping the source tables\. \*\/[\s\S]*?(?=  \/\* v2\.0 - Final Update \*\/)/,'');
 assert.equal(r.appSha256,sha(Buffer.from(desktop)),'desktop source changed beyond mobile-only contract');
 assert.equal(r.syntheticOnly,true);assert.equal(r.externalRequestsAllowed,false);
 const mobile=JSON.parse(read('sop/images/mobile-capture.json'));
 assert.equal(mobile.appSha256,sha(read('index.html')));assert.equal(mobile.syntheticOnly,true);assert.equal(mobile.externalRequestsAllowed,false);
 assert.match(mobile.device,/iPhone 13 WebKit/);assert.equal(mobile.viewport.width,390);assert.equal(mobile.pageErrors,0);assert.equal(mobile.offlineScanAfterImport,true);assert.equal(mobile.offlineFileOpenProof,false);
 assert.deepEqual([mobile.enabled,mobile.issued,mobile.returned,mobile.completed,mobile.excluded],[2,2,2,2,2]);
 assert.deepEqual([r.enabled,r.issued,r.returned,r.completed,r.excluded],[2,2,2,2,2]);
 assert.deepEqual(r.downloadSheets,['更新後名單','單位統計看板','掃描紀錄']);
 assert.equal(r.handoffRestored,true);assert.equal(r.offlineImportAndScan,true);assert.equal(r.pageErrors,0);
 for(let i=1;i<=12;i++)assert.match(sop,new RegExp('id="step-'+i+'"'));
 assert.match(sop,/合成教學示意（非現場實拍）/);
 assert.match(sop,/合成教學示意（非 Excel 實拍）/);
 const refs=[...sop.matchAll(/<img[^>]+src="images\/([^"]+)"/g)].map(m=>m[1]);
 const all=[...r.images,...mobile.images];
 assert.deepEqual([...refs].sort(),all.map(x=>x.name).sort());
 assert.match(sop,/非實體 iPhone 截圖/);
 for(const im of all){
  const b=read('sop/images/'+im.name);assert.equal(sha(b),im.sha256);assert.deepEqual([b.readUInt32BE(16),b.readUInt32BE(20)],[im.width,im.height]);
 }
 assert.equal(fs.readdirSync(path.join(site,'sop/images')).filter(x=>x.endsWith('.png')).length,all.length);
});
