import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {chromium,webkit,devices} from 'playwright';
const site=fileURLToPath(new URL('../site/',import.meta.url));
const allowed=/^\/sop\/(?:index\.html|guide\.css|guide\.js|images\/[a-z0-9-]+\.png|details\/(desktop|mobile)-(handoff|mapping|scanner|notes|filters|undo)\.png)$/;
const server=createServer((req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');let path=u.pathname;
 if(path==='/sop/')path='/sop/index.html';
 if(!allowed.test(path)){res.writeHead(404);res.end();return;}
 try{res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; base-uri 'none'");res.setHeader('content-type',path.endsWith('.png')?'image/png':path.endsWith('.css')?'text/css; charset=utf-8':path.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8');res.end(readFileSync(resolve(site,path.slice(1))));}
 catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const capture=process.env.SOP_GUIDE_CAPTURE_DIR,detailCapture=process.env.SOP_DETAIL_REVIEW_DIR;
const variants=[{name:'desktop',engine:chromium,opts:{viewport:{width:1280,height:900}},sizes:[[1280,900]]},{name:'android',engine:chromium,opts:devices['Pixel 7'],sizes:[[320,640],[375,667],[390,844],[430,932],[844,390]]},{name:'ios',engine:webkit,opts:devices['iPhone 13'],sizes:[[320,640],[375,667],[390,844],[430,932],[844,390]]}];
try{
 for(const v of variants){
  const browser=await v.engine.launch({headless:true});try{
   const context=await browser.newContext(v.opts);const page=await context.newPage(),blocked=[],errors=[];
   await context.route('**/*',async route=>{if(route.request().url().startsWith(origin+'/'))await route.continue();else{blocked.push('external');await route.abort();}});
   page.on('pageerror',()=>errors.push('pageerror'));
   await page.addInitScript(()=>{window.__guidePrintCount=0;window.print=()=>{window.__guidePrintCount++;};});
   await page.goto(origin+'/sop/');await page.evaluate(async()=>{await Promise.all([...document.images].map(i=>i.decode()));await document.fonts.ready;});
   await page.locator('#printGuide').click();assert.equal(await page.evaluate(()=>window.__guidePrintCount),1);
   for(const [width,height] of v.sizes){
    await page.setViewportSize({width,height});
    const r=await page.evaluate(({width})=>{
     const bad=[],visible=e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0;},inside=e=>{const b=e.getBoundingClientRect();return b.left>=-1&&b.right<=width+1;};
     if(document.documentElement.scrollWidth>width+1||innerWidth>width+1)bad.push('page-width');
     const sections=[...document.querySelectorAll('.step')];
     if(sections.map(s=>s.id).join(',')!==Array.from({length:12},(_,i)=>'step-'+(i+1)).join(','))bad.push('original-order');
     if(document.querySelectorAll('.op-card').length!==12||document.querySelectorAll('.appendix').length!==3)bad.push('original-cards');
     const pairs=[...document.querySelectorAll('.device-screens')];
     let pairCount=0;
     for(const p of pairs){
      const screens=[...p.querySelectorAll(':scope > .device-screen')];if(screens.length!==2&&screens.length!==4)bad.push('paired-label-count');
      for(let j=0;j<screens.length;j+=2){const d=screens[j],m=screens[j+1],dl=d?.querySelector('.view-label'),ml=m?.querySelector('.view-label');
       if(!d?.classList.contains('desktop')||!m?.classList.contains('mobile')||!dl?.textContent.includes('電腦操作')||!ml?.textContent.includes('手機操作')||dl.querySelector('b')?.textContent!==ml.querySelector('b')?.textContent||d.querySelectorAll('img').length!==1||m.querySelectorAll('img').length!==1)bad.push('paired-label');
       pairCount++;
      }
      for(const i of p.querySelectorAll('img'))if(!i.complete||!i.naturalWidth||!visible(i)||!inside(i)||i.getBoundingClientRect().width<Math.min(200,i.naturalWidth))bad.push('paired-image');
     }
     const flow=[...document.querySelectorAll('.original-flow-cards')];if(flow.map(x=>x.children.length).join(',')!=='4,5')bad.push('original-flow');
     for(const x of flow.flatMap(l=>[...l.children]))if(!visible(x)||!inside(x)||getComputedStyle(x,'::after').content==='none')bad.push('flow-card');
     const copy=document.querySelector('.original-copy');
     if(!copy||!inside(copy)||copy.querySelectorAll('.copy-stage').length!==2)bad.push('copy-two-stages');
     const mobile=width<=760;
     for(const x of copy.querySelectorAll('.copy-stage')){
      const grid=x.querySelector('.copy-grid'),m=x.querySelector('.copy-mobile');
      if(mobile){if(visible(grid)||!visible(m)||!inside(m))bad.push('mobile-copy');for(const r of m.querySelectorAll('.copy-range'))if(!visible(r)||!inside(r)||parseFloat(getComputedStyle(r).borderTopWidth)!==4)bad.push('mobile-range');}
      else{if(visible(m)||!visible(grid)||!inside(grid))bad.push('desktop-copy');const head=grid.querySelector('th:nth-child(2)');if(parseFloat(getComputedStyle(head).borderLeftWidth)!==4||parseFloat(getComputedStyle(head).borderTopWidth)!==4)bad.push('desktop-range');}
     }
     const details=document.querySelector('#function-details');
     if(details){
      const groups=[...details.querySelectorAll('.detail-group')];if(groups.length!==6||details.querySelectorAll('.detail-control').length!==20)bad.push('detail-completeness');
      for(const d of groups){if(!inside(d)||d.querySelectorAll('img').length!==2)bad.push('detail-group');for(const i of d.querySelectorAll('img'))if(!i.complete||!i.naturalWidth||!visible(i)||!inside(i))bad.push('detail-image');}
      for(const c of details.querySelectorAll('.detail-control'))if(!inside(c)||c.querySelectorAll('dt').length!==5)bad.push('detail-facts');
     }
     return {bad,pairs:pairCount,figures:document.querySelectorAll('.device-screens img').length,flows:flow.map(x=>x.children.length),details:details?.querySelectorAll('img').length??0};
    },{width});
    assert.deepEqual(r.bad,[],v.name+' '+width+' original layout');assert.deepEqual([r.pairs,r.figures,r.flows],[15,30,[4,5]]);assert.equal(r.details,12);
    console.log('Original workflow actual guide',v.name,width,height,'12 steps, 30 real screenshots, historical flow cards 4+5 and exact copy region');
    if(detailCapture&&(v.name==='desktop'||(v.name==='ios'&&width===390))){
     mkdirSync(detailCapture,{recursive:true});
     for(const [label,selector] of [['handoff','[data-detail-group="handoff"] .detail-screens'],['filters','[data-detail-group="filters"] .detail-screens'],['purpose','[data-control="json-export"]']]){
      await page.locator(selector).screenshot({path:resolve(detailCapture,v.name+'-'+label+'.png'),animations:'disabled',scale:'css'});
     }
    }
    if(capture&&(v.name==='desktop'||(v.name==='ios'&&width===390))){
     mkdirSync(capture,{recursive:true});
     for(const [label,selector] of [['step-1','#step-1'],['figure-7','[data-original-figure="7"]'],['figure-11','[data-original-figure="11"]'],['figure-16','[data-original-figure="16"]']]){
      await page.locator(selector).screenshot({path:resolve(capture,v.name+'-'+label+'.png'),animations:'disabled',scale:'css'});
     }
    }
   }
   assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);await context.close();
  }finally{await browser.close();}
 }
}finally{await new Promise(r=>server.close(r));}
