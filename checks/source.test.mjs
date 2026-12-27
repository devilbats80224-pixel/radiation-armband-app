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
 assert.equal(r.appSha256,sha(read('index.html')),'desktop recapture exact current app');
 assert.equal(r.syntheticOnly,true);assert.equal(r.externalRequestsAllowed,false);
 const mobile=JSON.parse(read('sop/images/mobile-capture.json'));
 assert.equal(mobile.appSha256,sha(read('index.html')));assert.equal(mobile.syntheticOnly,true);assert.equal(mobile.externalRequestsAllowed,false);
 assert.match(mobile.device,/iPhone 13 WebKit/);assert.equal(mobile.viewport.width,390);assert.equal(mobile.pageErrors,0);assert.equal(mobile.offlineScanAfterImport,true);assert.equal(mobile.offlineFileOpenProof,false);
 assert.deepEqual([mobile.enabled,mobile.issued,mobile.returned,mobile.completed,mobile.excluded],[2,2,2,2,2]);
 assert.deepEqual([r.enabled,r.issued,r.returned,r.completed,r.excluded],[2,2,2,2,2]);
 assert.deepEqual(r.downloadSheets,['更新後名單','單位統計看板','掃描紀錄']);
 assert.equal(r.handoffRestored,true);assert.equal(r.offlineImportAndScan,true);assert.equal(r.pageErrors,0);
 for(let i=1;i<=12;i++)assert.match(sop,new RegExp('id="step-'+i+'"'));
 assert.equal(sha(read('sop/original/07_department_bag_sorting.png')),'2ad82f1f5c169b4eb2f1cc643a2174e0e64579a7283a3eedc062732ef1c15f4e');
 assert.equal(sha(read('sop/original/11_cabinet_exchange_flow.png')),'00dc07f1294eab7b988cec762e221ae964cfd4ca81695fbe1936d95af2503f61');
 assert.equal((sop.match(/<figure\b/g)||[]).length,16);
 assert.match(sop,/合成教學示意（非 Excel 實拍）/);
 const refs=[...sop.matchAll(/<img[^>]+src="images\/([^"]+)"/g)].map(m=>m[1]);
 const all=[...r.images,...mobile.images];
 assert.deepEqual([...refs].sort(),all.map(x=>x.name).sort());
 assert.match(sop,/非實體 iPhone 截圖/);
 assert.doesNotMatch(sop,/iPhone 操作/);
 assert.equal((sop.match(/電腦操作/g)||[]).length,16);assert.equal((sop.match(/手機操作/g)||[]).length,16);
 for(const e of r.images){assert.deepEqual([e.width,e.height],[1280,1000],'full desktop context');}
 for(const [receipt,run] of [[r,52122137463],[mobile,52122140773]]){assert.equal(receipt.sourceCommit,"d761c85484ece80b996986709c1ebe6e09c16407");assert.equal(receipt.captureRun,run);assert.match(receipt.artifactDigest,/^sha256:[a-f0-9]{64}$/);assert.equal(receipt.images.length,16);}
 for(const im of all){
  const b=read('sop/images/'+im.name);assert.equal(sha(b),im.sha256);assert.deepEqual([b.readUInt32BE(16),b.readUInt32BE(20)],[im.width,im.height]);
 }
 assert.equal(fs.readdirSync(path.join(site,'sop/images')).filter(x=>x.endsWith('.png')).length,all.length);
});

test('exact historical 12-step baseline pins preserve operation cards, quick-flow, TOC, captions and appendices in order',()=>{
 const p=JSON.parse(fs.readFileSync(new URL('./original-sop-pins.json',import.meta.url),'utf8'));
 assert.equal(p.historicalSopSHA256,'c24297603a28ee4c26052ad547a357c4e4490ecf2a9f6e664584115d5d073ace');
 const patterns={operationCards:/<aside class="card op-card">[\s\S]*?<\/aside>/g,quickFlow:/<div class="quick-flow">[\s\S]*?<\/div>/g,toc:/<section class="panel mini-toc">[\s\S]*?<\/section>/g,appendices:/<section class="panel appendix"[^>]*>[\s\S]*?<\/section>/g,originalCaptions:/<figcaption>[\s\S]*?<\/figcaption>/g,headings:/<h[123]>[\s\S]*?<\/h[123]>/g};
 for(const [name,pattern] of Object.entries(patterns)){
  const found=(sop.match(pattern)||[]).map(x=>sha(Buffer.from(x)));
  const pins=p.originalTextBlocks[name];let next=0;for(const h of found)if(h===pins[next])next++;
  assert.deepEqual(found,pins,'historical original exact semantic blocks (no extra original captions/headings): '+name);
 }
 assert.deepEqual(p.originalTextBlocks.operationCards.length,12);
 for(const [id,key] of [[7,'originalFigure7'],[11,'originalFigure11']]){
  const block=sop.match(new RegExp('data-original-figure="'+id+'"[\\s\\S]*?<\\/ol>'))?.[0];assert.ok(block,'restored visual original figure '+id);
  const order=[...block.matchAll(/class="flow-title">([^<]+)</g)].map(m=>m[1]);assert.deepEqual(order,p[key]);
 }
 const copy=sop.match(/data-original-figure="16"[\s\S]*?<figcaption>/)?.[0];assert.ok(copy);
 assert.equal((copy.match(/<th>本期領取<\/th><th>上期繳回<\/th><th>單月份條碼<\/th><th>雙月份條碼<\/th>/g)||[]).length,2);
 assert.equal((copy.match(/class="copy-range"/g)||[]).length,4);
 assert.match(sop,/<link rel="stylesheet" href="guide.css">/);
 assert.doesNotMatch(sop,/<style\b|\sstyle=|\sonclick=/i);
 assert.match(sop,/id="printGuide"/);
 assert.doesNotMatch(sop,/original-guide-note|flow-detail|圖 14b|功能與按鈕詳解/);
});

test('original HTML body remains exact outside allowed figure visual replacement and safe action links',()=>{
 const pins=JSON.parse(fs.readFileSync(new URL('./original-sop-pins.json',import.meta.url),'utf8'));
 const originalBody=sop.slice(sop.indexOf('<body>'),sop.indexOf('</body>')+7)
  .replace(/\n        <div>操作畫面使用合成教學名單[^<]+<\/div>/,'')
  .replace(/<div class="hero-actions">[\s\S]*?<\/div>/,'<div class="hero-actions"></div>')
  .replace(/(<figure\b[^>]*>)[\s\S]*?(<figcaption>[\s\S]*?<\/figcaption>)[\s\S]*?<\/figure>/g,'$1$2</figure>');
 assert.equal(sha(Buffer.from(originalBody)),pins.originalBodyOutsideApprovedVisualAndLinkSubstitutionSHA256);
});
