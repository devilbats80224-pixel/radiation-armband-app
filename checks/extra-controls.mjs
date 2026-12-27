import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
export const extraControlIds=['json-export','json-import','map-current','map-previous','map-single','map-double','month-double','operator','barcode-enter','quick-lost','quick-transfer','quick-disabled','quick-new','search','filter-all','filter-issue','filter-return','filter-incomplete','undo','reset'];

// Authentic current app controls, after actual synthetic main workflow and JSON round-trip.
// All mutations below are confined to those two browser fixture pages; there is no production state.
export async function verifyExtraControls(page,handoff,{device,promptQueue,appSha256}){
 const dest=process.env.SOP_EXTRA_CAPTURE_DIR;const captures=[];
 const press=async l=>device==='mobile'?l.tap():l.click();
 async function capture(p,key,loc){
  if(!dest)return;
  if(typeof loc==='string')loc=p.locator(loc);
  await loc.scrollIntoViewIfNeeded();
  const crop=await loc.evaluate(e=>{
   const r=e.getBoundingClientRect(),w=innerWidth,h=innerHeight;
   const left=Math.max(2,r.left-4),top=Math.max(2,r.top-4),right=Math.min(w-2,r.right+4),bottom=Math.min(h-2,r.bottom+4);
   if(r.left<0||r.right>w+1||r.top<0||r.bottom>h+1||right-left<10||bottom-top<10)throw Error('exact extra control outside actual viewport');
   const marker=document.createElement('div');marker.id='extra-sop-marker';marker.setAttribute('aria-hidden','true');
   Object.assign(marker.style,{position:'fixed',left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px',border:'5px solid #d40000',outline:'1px solid white',boxSizing:'border-box',pointerEvents:'none',zIndex:'2147483647'});document.body.append(marker);
   const cw=Math.min(w,Math.max(320,Math.ceil(right-left+48))),ch=Math.min(h,Math.max(190,Math.ceil(bottom-top+110)));
   return {x:Math.max(0,Math.min(w-cw,Math.floor((left+right-cw)/2))),y:Math.max(0,Math.min(h-ch,Math.floor((top+bottom-ch)/2))),width:cw,height:ch};
  });
  let b;try{b=await p.screenshot({clip:crop,animations:'disabled',scale:'css'});}finally{await p.locator('#extra-sop-marker').evaluate(e=>e.remove());}
  const name=device+'-'+key+'.png';mkdirSync(dest,{recursive:true});writeFileSync(resolve(dest,name),b);
  captures.push({key,name,sha256:sha(b),width:b.readUInt32BE(16),height:b.readUInt32BE(20)});
 }
 await capture(page,'json-export','#exportStateBtn');await capture(handoff,'json-import','#importStateInput');
 for(const [key,id,index] of [['map-current','colCurrentFlag','5'],['map-previous','colPrevFlag','6'],['map-single','colSingleBarcode','7'],['map-double','colDoubleBarcode','8']]){
  const l=handoff.locator('#'+id);assert.equal(await l.inputValue(),index);await capture(handoff,key,l);
 }
 const double=handoff.locator('input[name=currentType][value=double]');await double.check();assert.ok(await double.isChecked());await capture(handoff,'month-double',double.locator('..'));await handoff.locator('input[name=currentType][value=single]').check();
 const operator=handoff.locator('#operatorInput');await operator.fill('教學交接班');await capture(handoff,'operator',operator);
 const search=handoff.locator('#rosterSearchInput');await search.fill('DEMO-001');assert.equal(await handoff.locator('#statusTable tbody tr').count(),1);await capture(handoff,'search',search);await search.fill('');
 const active=handoff.locator('[data-filter=all]');await press(active);assert.equal(await handoff.locator('#statusTable tbody tr').count(),4);await capture(handoff,'filter-all',active);
 // The imported state is complete. Undo only the newest successful return in the synthetic copy.
 const record=handoff.locator('#logTable tbody tr').filter({hasText:'TEACH-D-B'}).filter({hasText:'已記錄為繳回'});assert.equal(await record.count(),1);
 const undo=record.getByRole('button',{name:'撤銷',exact:true});await capture(handoff,'undo',undo);await press(undo);
 assert.equal(await handoff.locator('#sumReturn').innerText(),'1');assert.match(await record.innerText(),/已撤銷/);
 for(const [key,value,count] of [['filter-issue','issue-todo',0],['filter-return','return-todo',1],['filter-incomplete','all-todo',1]]){
  const l=handoff.locator('[data-filter='+value+']');await press(l);assert.equal(await handoff.locator('#statusTable tbody tr').count(),count);await capture(handoff,key,l);
 }
 await press(active);
 await handoff.locator('input[name=scanMode][value=return]').check();
 const barcode=handoff.locator('#barcodeInput');await barcode.fill('TEACH-D-B');await capture(handoff,'barcode-enter',barcode);await barcode.press('Enter');
 await handoff.waitForFunction(()=>document.querySelector('#lastMessage').textContent.includes('已記錄為繳回'));
 assert.equal(await handoff.locator('#sumReturn').innerText(),'2');assert.match(await handoff.locator('#logTable tbody tr').first().innerText(),/教學交接班/);
 // Last scanned original fixture row can be annotated after all existing baseline assertions.
 const row=page.locator('#rosterPreview tbody tr').filter({hasText:'教學人員乙'});assert.equal(await row.count(),1);
 for(const [key,label] of [['quick-lost','臂章遺失'],['quick-transfer','離職/調職'],['quick-disabled','本月停用'],['quick-new','新進只領本期']]){
  const l=page.getByRole('button',{name:label,exact:true});await capture(page,key,l);
  promptQueue.push(label);await press(l);await page.waitForFunction(v=>document.querySelector('#lastMessage').textContent.includes(v),label);
  assert.equal(await row.locator('td').nth(4).innerText(),label);
  if(label==='離職/調職'||label==='本月停用')assert.equal(await page.locator('#sumEnabled').innerText(),'1');
  else assert.equal(await page.locator('#sumEnabled').innerText(),'2');
  if(label==='新進只領本期')assert.equal(await page.locator('#targetReturn').innerText(),'1');
 }
 promptQueue.push('本月新增');await press(page.getByRole('button',{name:'新進只領本期',exact:true}));
 assert.equal(await row.locator('td').nth(4).innerText(),'本月新增');
 // Reset confirmation and actual result are demonstrated only on the separate imported fixture.
 const reset=handoff.locator('#resetBtn');await capture(handoff,'reset',reset);await press(reset);
 await handoff.waitForFunction(()=>document.querySelector('#lastMessage').textContent.includes('已清除'));
 assert.equal(await handoff.locator('#sumIssue').innerText(),'0');assert.equal(await handoff.locator('#sumReturn').innerText(),'0');assert.equal(await handoff.locator('#logTable tbody tr').count(),0);
 if(dest){assert.deepEqual(captures.map(x=>x.key).sort(),[...extraControlIds].sort());writeFileSync(resolve(dest,device+'-capture.json'),JSON.stringify({appSha256,device,syntheticOnly:true,images:captures},null,2)+'\n');}
 console.log('Actual supplemental controls PASS',device,'20 exact controls, JSON handoff, undo/re-scan, four notes, search/filters and reset');
}
