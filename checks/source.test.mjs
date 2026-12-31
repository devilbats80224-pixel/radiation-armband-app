import {fabhubPriorHtml} from "./fabhub-provenance.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const site=fileURLToPath(new URL('../site/',import.meta.url));
const read=p=>fs.readFileSync(path.join(site,p));
const app=read('index.html').toString(),fullSop=read('sop/index.html').toString();
const edition=(mode)=>{const body=fullSop.match(new RegExp('<main[^>]*data-guide-panel="'+mode+'"[^>]*>([\\s\\S]*?)<\\/main>'))?.[1];assert.ok(body);return fullSop.slice(0,fullSop.indexOf('<body>'))+'<body>\n  <main class="container">'+body.replace(new RegExp('(?<![-\\w])id="'+mode+'-','g'),'id="').replaceAll('href="#'+mode+'-','href="#')+'</main>\n</body>';};
const desktopEdition=edition('desktop'),phoneEdition=edition('phone');
const separate=html=>{const appendix=html.match(/    <section id="sop-intent-appendix"[\s\S]*?<\/section>\n/)?.[0];assert.ok(appendix);return [html.replace(appendix,''),appendix];};
const [sop,desktopAppendix]=separate(desktopEdition),[phoneSop,phoneAppendix]=separate(phoneEdition),appendix=desktopAppendix+phoneAppendix;
const sha=b=>createHash('sha256').update(b).digest('hex');
// Screenshot receipts identify the historical capture source, not a requirement that future app code never changes.
const historicalCaptureAppSha='0e5a4fe190b4c076d631df9927f5c491c9ab74b85c45c7faf851f2573d6680dc';
const historicalAnnotatedCaptureAppSha='4af8be5e7aab6f47fceecd0ace8271fce49da0acbe54e9d6db1cbbfa6979e069';
test('standalone offline HTML has empty startup roster and manual handoff, no bundled sensitive data',()=>{
 assert.ok(app.length>1_000_000);
 assert.match(app,/let header = \[\];\s*let rows = \[\];/);
 assert.match(app,/let logData = \[\];/);
 assert.match(app,/function saveState\(\) \{ \/\* no-op \*\//);
 assert.doesNotMatch(app,/localStorage\.clear\s*\(/);
 assert.doesNotMatch(app,/<script[^>]+src\s*=/i);
 assert.doesNotMatch(fabhubPriorHtml(app,"index.html"),/<link[^>]+href\s*=/i);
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
test('all twelve original steps retain current genuine public schema screenshots and safe historical aggregate only',()=>{
 const desktop=JSON.parse(read('sop/images/capture.json')),mobile=JSON.parse(read('sop/images/mobile-capture.json'));
 const headers=['單位','課別','工號','姓名','備註','本期領取','上期繳回','單月份條碼','雙月份條碼'];
 for(const [r,run] of [[desktop,52132557771],[mobile,52132561015]]){
  assert.equal(r.schema,'radiation-public-schema-capture-v1');assert.equal(r.appSha256,historicalCaptureAppSha);assert.equal(r.publicHeaderOnly,true);
  assert.deepEqual(r.headers,headers);assert.equal(r.recordCount,0);assert.equal(r.scanCount,0);assert.equal(r.externalRequestsAllowed,false);
  assert.equal(r.sourceCommit,'26651880b37f9310c013851c7a2a75ef2abcaafc');assert.equal(r.captureRun,run);assert.match(r.artifactDigest,/^sha256:[a-f0-9]{64}$/);
  assert.equal(r.images.length,13);assert.equal(r.images.filter(i=>i.blankStartupRetained===true).length,1);
 }
 assert.match(mobile.device,/iPhone 13 WebKit/);
 for(let i=1;i<=12;i++)assert.match(sop,new RegExp('id="step-'+i+'"'));
 assert.equal(sha(read('sop/original/07_department_bag_sorting.png')),'2ad82f1f5c169b4eb2f1cc643a2174e0e64579a7283a3eedc062732ef1c15f4e');
 assert.equal(sha(read('sop/original/11_cabinet_exchange_flow.png')),'00dc07f1294eab7b988cec762e221ae964cfd4ca81695fbe1936d95af2503f61');
 assert.equal(sha(read('sop/original/14_status_summary.png')),'c71329805cf282ebe7e76cab5fe4d2e822f647ada6d559652b3a5f816452e79c');
 assert.match(sop,/原版公開實例：啟用、發放、繳回及完成更換皆為 12/);
 assert.match(sop,/原版公開欄位示意（非 Excel 實拍，無人員資料）/);assert.doesNotMatch(sop,/DEMO-\d|TEACH-[SD]-|教學人員/);
 const refs=[...(sop+phoneSop).matchAll(/<img[^>]+src="images\/([^"]+)"/g)].map(m=>m[1]);const all=[...desktop.images,...mobile.images];
 assert.deepEqual([...refs].sort(),all.map(x=>x.name).sort());
 assert.match(sop,/非實體 iPhone 截圖/);assert.doesNotMatch(sop,/iPhone 操作/);
 assert.equal((sop.match(/<figure\b/g)||[]).length,16);assert.equal((sop.match(/電腦操作/g)||[]).length,13);assert.equal((phoneSop.match(/手機操作/g)||[]).length,13);
 for(const i of all){const b=read('sop/images/'+i.name);assert.equal(sha(b),i.sha256);assert.deepEqual([b.readUInt32BE(16),b.readUInt32BE(20)],[i.width,i.height]);}
 for(const i of desktop.images)assert.deepEqual([i.width,i.height],[1280,1000]);
 for(const i of mobile.images)assert.deepEqual([i.width,i.height],[390,664]);
 assert.equal(fs.readdirSync(path.join(site,'sop/images')).filter(x=>x.endsWith('.png')).length,36);
});

test('exact historical 12-step baseline pins preserve operation cards, quick-flow, TOC, captions and appendices in order',()=>{
 const p=JSON.parse(fs.readFileSync(new URL('./original-sop-pins.json',import.meta.url),'utf8'));
 assert.equal(p.historicalSopSHA256,'c24297603a28ee4c26052ad547a357c4e4490ecf2a9f6e664584115d5d073ace');
 const patterns={operationCards:/<aside class="card op-card">[\s\S]*?<\/aside>/g,quickFlow:/<div class="quick-flow">[\s\S]*?<\/div>/g,toc:/<section class="panel mini-toc">[\s\S]*?<\/section>/g,appendices:/<section class="panel appendix"[^>]*>[\s\S]*?<\/section>/g,originalCaptions:/<figcaption>[\s\S]*?<\/figcaption>/g,headings:/<h[123]>[\s\S]*?<\/h[123]>/g};
 for(const [name,pattern] of Object.entries(patterns)){
  for(const html of [sop,phoneSop]){const found=(html.match(pattern)||[]).map(x=>sha(Buffer.from(x)));
  const pins=p.originalTextBlocks[name];let next=0;for(const h of found)if(h===pins[next])next++;
  assert.deepEqual(found,pins,'historical original exact semantic blocks (no extra original captions/headings): '+name);}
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
  .replace(/\n        <div>操作畫面使用原版公開欄位範本[^<]+<\/div>/,'')
  .replace(/<div class="hero-actions">[\s\S]*?<\/div>/,'<div class="hero-actions"></div>')
  .replace(/(<figure\b[^>]*>)[\s\S]*?(<figcaption>[\s\S]*?<\/figcaption>)[\s\S]*?<\/figure>/g,'$1$2</figure>');
 assert.equal(sha(Buffer.from(originalBody)),pins.originalBodyOutsideApprovedVisualAndLinkSubstitutionSHA256);
});

test('additive optional guide uses exact actual public current control receipts and preserves safety conditions',()=>{
 const r=JSON.parse(fs.readFileSync(new URL('./sop-intent-receipt.json',import.meta.url),'utf8'));
 assert.equal(r.sourceCommit,'b4304fbf72227881e126cca8c955a571ffaf1872');
 const refs=[...appendix.matchAll(/src="images\/([^"]+)"/g)].map(x=>x[1]);const expected=[];
 for(const d of ['desktop','mobile']){const v=r.devices[d];assert.equal(v.appSha256,historicalCaptureAppSha);assert.equal(v.recordCount,0);assert.equal(v.scanCount,0);assert.equal(v.publicHeaderOnly,true);assert.equal(v.externalRequestsAllowed,false);assert.equal(v.images.length,5);for(const i of v.images){expected.push(i.name);assert.equal(sha(read('sop/images/'+i.name)),i.sha256);}}
 assert.deepEqual(refs.sort(),expected.sort());assert.equal(new Set(refs).size,10);
 for(const x of ['不更改任何掃描狀態','最後一筆成功掃描','不修改原 Excel 檔','未執行','尚未選檔'])assert.ok(appendix.includes(x));
 for(const html of [desktopEdition,phoneEdition])assert.ok(html.indexOf('id="appendix-c"')<html.indexOf('id="sop-intent-appendix"'));
});


// FabHub: app identity and exact icon assets; preserve existing source-only guide provenance.
test("FabHub home screen icons match portal and metadata is valid",async()=>{const F=await import("node:fs/promises"),A=await import("node:assert/strict"),C=await import("node:crypto");const sha=x=>C.createHash("sha256").update(x).digest("hex"),root="site/";const entries=["index.html"],spec={"180":{"path":"fabhub-icon-180.png","sha":"82796ea9e032f2814dacba8f55e383f8bfdb6009ec98ceaf75e870e49086786a","purpose":"any"},"192":{"path":"fabhub-icon-192.png","sha":"eb59b3a27da0171af26f8be91ebf0c00891ca6833c829302c93e273814fcc40e","purpose":"any"},"512":{"path":"fabhub-icon-512.png","sha":"13e9c63f5550b24acde57694a6fc884c88e7875a9f7a063f6d947450937534af","purpose":"any maskable"}},expectedIdentity={"name":"輻射臂章檢點","short_name":"輻射臂章","start_url":"./","scope":"./","display":"browser"};const manifest=JSON.parse(await F.readFile(root+"manifest.webmanifest","utf8"));const {icons,...identity}=manifest;A.deepEqual(identity,expectedIdentity);A.deepEqual(icons,[...["192","512"].map(s=>({src:"./"+spec[s].path,sizes:s+"x"+s,type:"image/png",purpose:spec[s].purpose}))]);for(const [size,item] of Object.entries(spec)){const b=await F.readFile(root+item.path);A.equal(sha(b),item.sha);A.equal(b.readUInt32BE(16),Number(size));A.equal(b.readUInt32BE(20),Number(size));}for(const entry of entries){const html=await F.readFile(root+entry,"utf8");A.equal((html.match(/rel="apple-touch-icon" sizes="180x180" href="\.\/fabhub-icon-180\.png"/g)||[]).length,1);A.equal((html.match(/rel="icon" type="image\/png" sizes="192x192" href="\.\/fabhub-icon-192\.png"/g)||[]).length,1);A.match(html,/rel=["']manifest["']/i);}});

test('all original real desktop and mobile screenshots receive exact red numbered action labels and adjacent guidance',()=>{
 const shots=[...fullSop.matchAll(/<div class="shot-visual" data-annotation-id="([^"]+)">[\s\S]*?<span class="shot-number" data-number="1"[^>]*>1<\/span><\/div>[\s\S]*?<span class="local-red-action"[^>]*>([^<]+)<\/span><\/div><p class="shot-next">([^<]+)<\/p>/g)];
 assert.equal(shots.length,36);assert.equal(new Set(shots.map(v=>v[1])).size,36);assert.doesNotMatch(fullSop,/class="shot-instruction"/);
 for(const [_,id,action,next] of shots){assert.match(action,/^1\s+[\u3400-\u9fff]/);assert.match(next,/[\u3400-\u9fff]/);}
 const css=read('sop/guide.css').toString();assert.match(css,/\.local-red-action\s*\{[^}]*color:#b70019/);assert.equal((fullSop.match(/class="local-red-action"/g)||[]).length,42);
 
});

test('exact screenshot annotation provenance and real public header-only native chooser path are preserved',()=>{
 const r=JSON.parse(read('sop/images/red-action-receipt.json'));
 assert.equal(r.sourceAppSHA,historicalAnnotatedCaptureAppSha);assert.equal(r.noNewPersonOrScanData,true);assert.equal(r.images.length,36);
 for(const e of r.images){const b=read('sop/images/'+e.file);assert.equal(sha(b),e.sha256);assert.ok(e.redPixelCount>100);assert.ok(e.action&&e.next);
  for(const rect of [e.redFrame,e.badge]){assert.ok(rect[0]>=0&&rect[1]>=0&&rect[0]+rect[2]<=e.width&&rect[1]+rect[3]<=e.height);}
  assert.ok(e.badge[2]>=12&&e.badge[3]>=12);
 }
 const n=JSON.parse(read('sop/native-picker-assets/receipt.json'));
 assert.equal(n.appSHA,historicalAnnotatedCaptureAppSha);assert.equal(n.actualRosterSelected,true);assert.equal(n.actualStateSelected,true);assert.equal(n.actualStateLoaded,true);assert.equal(n.actualNoPeople,true);assert.equal(n.rosterRows,0);assert.equal(n.scanRows,0);assert.equal(n.emptyStateNotActualExport,true);assert.equal(n.realNativeChooser,true);assert.equal(n.noPrivateFiles,true);assert.equal(n.captures.length,4);
 for(const e of n.captures){const b=read('sop/native-picker-assets/'+e.name);assert.equal(sha(b),e.sha256);assert.deepEqual([b.readUInt32BE(16),b.readUInt32BE(20)],[1440,1000]);assert.equal(e.windowTitle,'Open File');assert.ok(fullSop.includes('native-picker-assets/'+e.name));for(const [label,rect] of e.marks)assert.ok(fullSop.includes('data-native-control="'+label+'" data-native-rect="'+rect.join(',')+'"'));}
});

test('native desktop file picker retains readable normal-size exact next action on mobile',()=>{
 const native=[...fullSop.matchAll(/<div class="native-picker-shot">((?:(?!<div class="native-picker-shot">)[\s\S])*?)<p class="shot-next">([\s\S]*?)<\/p>/g)];assert.equal(native.length,4);
 for(const [_,body,next] of native){assert.match(next,/class="native-mobile-read">[^<]+</u);assert.match(body,/class="local-red-action"/u);}
 const css=read('sop/guide.css').toString();assert.match(css,/@media\s+screen\s+and\s+\(max-width:760px\)\{\.native-mobile-read\{display:block;font-size:1rem/u);
});

test('independent device editions retain exact original source images and exclusive native chooser',()=>{
 for(const [mode,html] of [['desktop',desktopEdition],['phone',phoneEdition]]){assert.equal((html.match(/class="device-screen /g)||[]).length,18);assert.doesNotMatch(html,new RegExp('class="device-screen '+(mode==='desktop'?'mobile':'desktop')+'"'));assert.equal((html.match(/class="native-picker-capture"/g)||[]).length,mode==='desktop'?4:0);}
 assert.equal((fullSop.match(/data-guide-panel=/g)||[]).length,2);assert.match(fullSop,/guide-mode\.js/);
});

test('standalone ExcelJS and FileSaver are embedded exactly once, before app logic',()=>{
 const scripts=[...app.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
 for(const [name,marker] of [['ExcelJS',/ExcelJS [^\n]+|sourceMappingURL=exceljs\.min\.js\.map/],['FileSaver',/sourceMappingURL=FileSaver\.min\.js\.map/]]){
  const matches=scripts.filter(m=>marker.test(m[1]));
  assert.equal(matches.length,1,name+' must be included once');
  assert.ok(matches[0].index<app.indexOf('let header = [];'),name+' must be available before the app');
 }
});
