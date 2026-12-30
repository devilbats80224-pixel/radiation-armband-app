{const {readFile:readPurpose}=await import('node:fs/promises');const purposeAssert=(await import('node:assert/strict')).default;const text=await readPurpose(new URL('../site/sop/index.html',import.meta.url),'utf8'), changes=JSON.parse(await readPurpose(new URL('./purpose-callout-changes.json',import.meta.url),'utf8'));purposeAssert.equal(changes.length,14);const im=[...text.matchAll(/<img\b[^>]*src="([^"]+)"[^>]*>/g)];for(const change of changes){const chunks=im.map((m,i)=>m[1].endsWith(change.image.split('/').at(-1))?text.slice(m.index+m[0].length,im[i+1]?.index??text.length):'');const labels=chunks.flatMap(c=>[...c.matchAll(/<span class="(?:local-red-action|adjacent-action)[^>]*>([\s\S]*?)<\/span>/g)].map(m=>m[1].replace(/<[^>]+>/g,'').replace(/^\d+\s+/,'').trim()));purposeAssert.ok(labels.includes(change.new),'actual adjacent purpose '+change.image+' '+change.new);}}
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
const site=fileURLToPath(new URL('../site/',import.meta.url));
const allowed=/^\/sop\/(?:index\.html|guide\.css|guide\.js|guide-mode\.js|images\/[a-z0-9-]+\.png|native-picker-assets\/[a-z0-9-]+\.png|original\/(07_department_bag_sorting|11_cabinet_exchange_flow|14_status_summary)\.png)$/;
const server=createServer((req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');let path=u.pathname;
 if(path==='/sop/')path='/sop/index.html';
 if(!allowed.test(path)){res.writeHead(404);res.end();return;}
 try{res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; base-uri 'none'");res.setHeader('content-type',path.endsWith('.png')?'image/png':path.endsWith('.css')?'text/css; charset=utf-8':path.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8');res.end(readFileSync(resolve(site,path.slice(1))));}
 catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const capture=process.env.SOP_GUIDE_CAPTURE_DIR;const annotations=JSON.parse(readFileSync(resolve(site,'sop/images/red-action-receipt.json'),'utf8')).images;
const variants=[{name:'desktop',engine:chromium,opts:{viewport:{width:1280,height:900}},sizes:[[1280,900]]},{name:'android',engine:chromium,opts:devices['Pixel 7'],sizes:[[320,640],[375,667],[390,844],[430,932],[844,390]]},{name:'ios',engine:webkit,opts:devices['iPhone 13'],sizes:[[320,640],[375,667],[390,844],[430,932],[844,390]]}];
try{
 for(const v of variants.filter(v=>!process.env.SOP_GUIDE_LOCAL_CHROME_PATH||v.engine===chromium)){
  const browser=await v.engine.launch({headless:true,...(process.env.SOP_GUIDE_LOCAL_CHROME_PATH?{executablePath:process.env.SOP_GUIDE_LOCAL_CHROME_PATH}:{})});try{
   const context=await browser.newContext(v.opts);const page=await context.newPage(),blocked=[],errors=[];
   await context.route('**/*',async route=>{if(route.request().url().startsWith(origin+'/'))await route.continue();else{blocked.push('external');await route.abort();}});
   page.on('pageerror',()=>errors.push('pageerror'));
   await page.addInitScript(()=>{window.__guidePrintCount=0;window.print=()=>{window.__guidePrintCount++;};});
   await page.goto(origin+'/sop/');await page.evaluate(async()=>{await Promise.all([...document.images].map(i=>i.decode()));await document.fonts.ready;});
   const mode=v.name==='desktop'?'desktop':'phone';await page.waitForFunction(m=>document.documentElement.dataset.guideMode===m,mode); await page.locator('[data-guide-panel]:visible [data-print-guide]').click();assert.equal(await page.evaluate(()=>window.__guidePrintCount),1);
   for(const [width,height] of v.sizes){
    await page.setViewportSize({width,height});
    const r=await page.evaluate(({width,annotations,mode})=>{const root=document.querySelector('[data-guide-panel]:not([hidden])');
     const bad=[],visible=e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0;},inside=e=>{const b=e.getBoundingClientRect();return b.left>=-1&&b.right<=width+1;};
     if(document.documentElement.scrollWidth>width+1||innerWidth>width+1)bad.push('page-width');
     const nearLocal=(z,box,s)=>{if(!z)return false;const [x,y,w,h]=z.dataset.actionRect.split(',').map(Number),r=z.getBoundingClientRect();return Math.abs(r.left-box.left-x*s)<=1&&Math.abs(r.top-box.top-y*s)<=1&&Math.abs(r.width-w*s)<=1&&Math.abs(r.height-h*s)<=1;};
     const numberBoxes=Array.from(root.querySelectorAll('.shot-visual'));
     if(numberBoxes.length!==18)bad.push('red-action-count');
     for(const e of numberBoxes){const im=e.querySelector('img'),rec=annotations.find(v=>v.file===im.getAttribute('src').split('/').at(-1)),box=e.getBoundingClientRect(),number=e.querySelector('.shot-number'),nr=number?.getBoundingClientRect(),s=box.width/rec.width;
      const [x,y,w,h]=rec.badge,head=e.parentElement.querySelector('.local-red-action'),tail=e.parentElement.nextElementSibling;
      if(!number||number.dataset.number!=='1'||!nr||Math.abs(nr.left-box.left-x*s)>1||Math.abs(nr.top-box.top-y*s)>1||getComputedStyle(head).color!=='rgb(183, 0, 25)'||!head.textContent.trim()||!tail.textContent.trim()||!inside(head)||!inside(tail)||!nearLocal(head,box,s))bad.push('red-action-'+e.dataset.annotationId);
     }
     const native=[...root.querySelectorAll('.native-picker-capture')];if(native.length!==(mode==='desktop'?4:0))bad.push('native-picker-count');
     for(const n of native){const image=n.querySelector('img'),r=n.getBoundingClientRect(),scale=r.width/1440,scroller=n.parentElement.parentElement,companion=scroller.nextElementSibling.querySelector('.native-mobile-read'),help=scroller.previousElementSibling,small=width<=760;
      if(!image.naturalWidth||!inside(scroller)||!companion||!companion.textContent.trim()||!help||!help.textContent.trim()||(small&&(getComputedStyle(scroller).overflowX!=='auto'||scroller.scrollWidth<1198||scroller.scrollWidth<=scroller.clientWidth||r.width<1198||getComputedStyle(companion).display!=='block'||parseFloat(getComputedStyle(companion).fontSize)<14||!inside(companion)))||(!small&&(!inside(image)||getComputedStyle(companion).display!=='none'))||![...n.parentElement.querySelectorAll('.local-red-action')].every(z=>nearLocal(z,r,scale)&&getComputedStyle(z).color==='rgb(183, 0, 25)'&&(!small||parseFloat(getComputedStyle(z).fontSize)>=14)))bad.push('native-ui');
      for(const b of n.querySelectorAll('.native-picker-box')){const [x,y,w,h]=b.dataset.nativeRect.split(',').map(Number),z=b.getBoundingClientRect();if(Math.abs(z.left-r.left-x*scale)>1||Math.abs(z.top-r.top-y*scale)>1||!b.dataset.number)bad.push('native-control');}
     }
     const sections=[...root.querySelectorAll('.step')];
     if(sections.map(s=>s.id).join(',')!==Array.from({length:12},(_,i)=>mode+'-step-'+(i+1)).join(','))bad.push('original-order');
     if(root.querySelectorAll('.op-card').length!==12||root.querySelectorAll('.appendix').length!==3)bad.push('original-cards');
     const pairs=[...root.querySelectorAll('.device-screens')];
     let pairCount=0;
     for(const p of pairs){
      const screens=[...p.querySelectorAll(':scope > .device-screen')];if(screens.length!==1&&screens.length!==2)bad.push('independent-label-count');
      for(const screen of screens){const label=screen.querySelector('.view-label');if(!screen.classList.contains(mode==='desktop'?'desktop':'mobile')||!label?.textContent.includes(mode==='desktop'?'電腦操作':'手機操作')||screen.querySelectorAll('img').length!==1)bad.push('independent-label');pairCount++;}
      for(const i of p.querySelectorAll('img'))if(!i.complete||!i.naturalWidth||!visible(i)||!inside(i)||i.getBoundingClientRect().width<Math.min(200,i.naturalWidth))bad.push('paired-image');
      if(width>=1000)for(const i of p.querySelectorAll('.desktop img'))if(i.getBoundingClientRect().width<800)bad.push('desktop-context-legibility');
     }
     const flow=[...root.querySelectorAll('.original-flow-cards')];if(flow.map(x=>x.children.length).join(',')!=='4,5')bad.push('original-flow');
     const mobileFlow=mode==='phone';const originals=[...root.querySelectorAll('.original-flow-image')];
     if(originals.length!==2||originals.some(i=>!i.naturalWidth||(mobileFlow?visible(i):!visible(i)||!inside(i))))bad.push('original-safe-diagram');
     for(const x of flow.flatMap(l=>[...l.children]))if(mobileFlow?(!visible(x)||!inside(x)||getComputedStyle(x,'::after').content==='none'):visible(x))bad.push('flow-card');
     const historical=root.querySelector('.historical-result img');if(!historical||historical.naturalWidth!==1448||!visible(historical)||!inside(historical)||!historical.parentElement.textContent.includes('皆為 12'))bad.push('original-safe-completed-result');
     const copy=root.querySelector('.original-copy');
     if(!copy||!inside(copy)||copy.querySelectorAll('.copy-stage').length!==2)bad.push('copy-two-stages');
     const mobile=mode==='phone';
     for(const x of copy.querySelectorAll('.copy-stage')){
      const grid=x.querySelector('.copy-grid'),m=x.querySelector('.copy-mobile');
      if(mobile){if(visible(grid)||!visible(m)||!inside(m))bad.push('mobile-copy');for(const r of m.querySelectorAll('.copy-range'))if(!visible(r)||!inside(r)||parseFloat(getComputedStyle(r).borderTopWidth)!==4)bad.push('mobile-range');}
      else{if(visible(m)||!visible(grid)||!inside(grid))bad.push('desktop-copy');const head=grid.querySelector('th:nth-child(2)');if(parseFloat(getComputedStyle(head).borderLeftWidth)!==4||parseFloat(getComputedStyle(head).borderTopWidth)!==4)bad.push('desktop-range');}
     }
     return {bad,pairs:pairCount,figures:root.querySelectorAll('.device-screens img').length,flows:flow.map(x=>x.children.length)};
    },{width,annotations,mode});
    assert.deepEqual(r.bad,[],v.name+' '+width+' original layout');assert.deepEqual([r.pairs,r.figures,r.flows],[18,18,[4,5]]);
    console.log('Original workflow actual guide',v.name,width,height,'12 steps, 18 real screenshots plus original appendix, historical flow cards 4+5 and exact copy region');
    if(capture&&(v.name==='desktop'||(v.name==='ios'&&width===390))){
     mkdirSync(capture,{recursive:true});
     for(const [label,selector] of [['step-1','#step-1'],['figure-7',v.name==='desktop'?'#step-7 .original-flow-image':'[data-original-figure="7"]'],['figure-11',v.name==='desktop'?'#step-9 .original-flow-image':'[data-original-figure="11"]'],['figure-16','[data-original-figure="16"]']]){
      await page.locator('[data-guide-panel]:visible '+selector.replace('#step-', '#'+mode+'-step-')).screenshot({path:resolve(capture,v.name+'-'+label+'.png'),animations:'disabled',scale:'css'});
     }
    }
   }
   const other=mode==='desktop'?'phone':'desktop';await page.locator('button[data-guide-mode="'+other+'"]').click();await page.waitForFunction(m=>document.documentElement.dataset.guideMode===m,other);await page.reload();await page.waitForFunction(m=>document.documentElement.dataset.guideMode===m,other);assert.equal(await page.locator('[data-guide-panel]:visible').count(),1);assert.equal(await page.locator('[data-guide-panel]:visible .device-screens img').count(),18);assert.equal(await page.locator('[data-guide-panel]:visible .mini-toc a').evaluateAll(xs=>xs.every(a=>document.querySelector(a.hash)?.closest('[data-guide-panel]')===a.closest('[data-guide-panel]'))),true);assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);await context.close();
  }finally{await browser.close();}
 }
}finally{await new Promise(r=>server.close(r));}
