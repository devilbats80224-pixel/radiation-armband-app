import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
export const extraGroups={handoff:['json-export','json-import'],mapping:['map-current','map-previous','map-single','map-double'],scanner:['month-double','operator','barcode-enter','reset'],notes:['quick-lost','quick-transfer','quick-disabled','quick-new'],filters:['search','filter-all','filter-issue','filter-return','filter-incomplete'],undo:['undo']};
export const extraControlIds=['json-export','json-import','map-current','map-previous','map-single','map-double','month-double','operator','barcode-enter','quick-lost','quick-transfer','quick-disabled','quick-new','search','filter-all','filter-issue','filter-return','filter-incomplete','undo','reset'];

// Authentic current app controls, after actual synthetic main workflow and JSON round-trip.
// All mutations below are confined to those two browser fixture pages; there is no production state.
export async function verifyExtraControls(page,handoff,{device,promptQueue,appSha256}){
 const dest=process.env.SOP_EXTRA_CAPTURE_DIR;const captures=[];
 const press=async l=>device==='mobile'?l.tap():l.click();
 async function group(p,key,entries){
  if(!dest)return;
  assert.deepEqual(entries.map(x=>x[0]),extraGroups[key]);
  const locs=entries.map(x=>typeof x[1]==='string'?p.locator(x[1]):x[1]);
  for(const loc of locs)assert.equal(await loc.count(),1);
  // Locate actual current controls; scroll the relevant UI region as a whole, never fabricate controls.
  await locs[0].scrollIntoViewIfNeeded();
  const handles=await Promise.all(locs.map(l=>l.elementHandle()));
  const ids=entries.map(([id])=>extraControlIds.indexOf(id)+1);
  const geometry=await p.evaluate(({handles,ids,key})=>{
   const w=innerWidth,h=innerHeight;
   const initial=handles.map(e=>e.getBoundingClientRect());
   const top=Math.min(...initial.map(r=>r.top))+scrollY,bottom=Math.max(...initial.map(r=>r.bottom))+scrollY;
   window.scrollTo(scrollX,Math.max(0,Math.floor((top+bottom-h)/2)));
   const rs=handles.map(e=>e.getBoundingClientRect());
   if(rs.some(r=>r.width<8||r.height<8||r.left<0||r.right>w+1||r.top<0||r.bottom>h+1))throw Error('group actual control outside viewport: '+key);
   const root=document.createElement('div');root.id='extra-sop-group';root.setAttribute('aria-hidden','true');
   rs.forEach((r,i)=>{
    const box=document.createElement('div');
    const left=Math.max(2,r.left-3),right=Math.min(w-2,r.right+3),top=Math.max(3,r.top-3),bottom=Math.min(h-2,r.bottom+3);
    Object.assign(box.style,{position:'fixed',left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px',boxSizing:'border-box',border:'5px solid #d40000',outline:'1px solid white',pointerEvents:'none',zIndex:2147483647});
    const badge=document.createElement('span');badge.textContent=String(ids[i]);Object.assign(badge.style,{position:'absolute',right:'-3px',top:top>19?'-19px':'0',padding:'1px 6px',borderRadius:'5px',font:'700 13px/18px system-ui',background:'#d40000',color:'white',border:'1px solid #fff',whiteSpace:'nowrap'});box.append(badge);root.append(box);
   });document.body.append(root);
   // Keep the full app-width context of the relevant section, with the exact controls surrounded by neighbouring labels/results.
   const minY=Math.min(...rs.map(r=>r.top)),maxY=Math.max(...rs.map(r=>r.bottom));const ch=Math.min(h,Math.max(key==='undo'?300:260,Math.ceil(maxY-minY+160)));
   const y=Math.max(0,Math.min(h-ch,Math.floor((minY+maxY-ch)/2)));
   return {crop:{x:0,y,width:w,height:ch},rects:rs.map((r,i)=>({number:ids[i],x:r.left,y:r.top-y,width:r.width,height:r.height}))};
  },{handles,ids,key});
  let b;try{b=await p.screenshot({clip:geometry.crop,animations:'disabled',scale:'css'});}finally{await p.locator('#extra-sop-group').evaluate(e=>e.remove());await Promise.all(handles.map(h=>h.dispose()));}
  const name=device+'-'+key+'.png';mkdirSync(dest,{recursive:true});writeFileSync(resolve(dest,name),b);
  captures.push({key,name,sha256:sha(b),width:b.readUInt32BE(16),height:b.readUInt32BE(20),controls:entries.map(([id])=>id),rects:geometry.rects});
 }
  await group(handoff,'handoff',[['json-export','#exportStateBtn'],['json-import','#importStateInput']]);
 for(const [key,id,index] of [['map-current','colCurrentFlag','5'],['map-previous','colPrevFlag','6'],['map-single','colSingleBarcode','7'],['map-double','colDoubleBarcode','8']]){
  const l=handoff.locator('#'+id);assert.equal(await l.inputValue(),index);
 }
 await group(handoff,'mapping',[['map-current','#colCurrentFlag'],['map-previous','#colPrevFlag'],['map-single','#colSingleBarcode'],['map-double','#colDoubleBarcode']]);
 const double=handoff.locator('input[name=currentType][value=double]');await double.check();assert.ok(await double.isChecked());
 const operator=handoff.locator('#operatorInput');await operator.fill('教學交接班');
 await handoff.locator('#barcodeInput').fill('TEACH-D-B');await group(handoff,'scanner',[['month-double',double.locator('..')],['operator','#operatorInput'],['barcode-enter','#barcodeInput'],['reset','#resetBtn']]);
 await handoff.locator('input[name=currentType][value=single]').check();
 const search=handoff.locator('#rosterSearchInput');await search.fill('DEMO-001');assert.equal(await handoff.locator('#statusTable tbody tr').count(),1);await search.fill('');
 const active=handoff.locator('[data-filter=all]');await press(active);assert.equal(await handoff.locator('#statusTable tbody tr').count(),4);
 // The imported state is complete. Undo only the newest successful return in the synthetic copy.
 const record=handoff.locator('#logTable tbody tr').filter({hasText:'TEACH-D-B'}).filter({hasText:'已記錄為繳回'});assert.equal(await record.count(),1);
 const undo=record.getByRole('button',{name:'撤銷',exact:true});await group(handoff,'undo',[['undo',undo]]);await press(undo);
 assert.equal(await handoff.locator('#sumReturn').innerText(),'1');assert.match(await record.innerText(),/已撤銷/);
 for(const [key,value,count] of [['filter-issue','issue-todo',0],['filter-return','return-todo',1],['filter-incomplete','all-todo',1]]){
  const l=handoff.locator('[data-filter='+value+']');await press(l);assert.equal(await handoff.locator('#statusTable tbody tr').count(),count);
 }
 await group(handoff,'filters',[['search','#rosterSearchInput'],['filter-all','[data-filter=all]'],['filter-issue','[data-filter=issue-todo]'],['filter-return','[data-filter=return-todo]'],['filter-incomplete','[data-filter=all-todo]']]);
 await press(active);
 await handoff.locator('input[name=scanMode][value=return]').check();
 const barcode=handoff.locator('#barcodeInput');await barcode.fill('TEACH-D-B');await barcode.press('Enter');
 await handoff.waitForFunction(()=>document.querySelector('#lastMessage').textContent.includes('已記錄為繳回'));
 assert.equal(await handoff.locator('#sumReturn').innerText(),'2');assert.match(await handoff.locator('#logTable tbody tr').first().innerText(),/教學交接班/);
 // Last scanned original fixture row can be annotated after all existing baseline assertions.
 await group(page,'notes',[['quick-lost',page.getByRole('button',{name:'臂章遺失',exact:true})],['quick-transfer',page.getByRole('button',{name:'離職/調職',exact:true})],['quick-disabled',page.getByRole('button',{name:'本月停用',exact:true})],['quick-new',page.getByRole('button',{name:'新進只領本期',exact:true})]]);
 const row=page.locator('#rosterPreview tbody tr').filter({hasText:'教學人員乙'});assert.equal(await row.count(),1);
 for(const [key,label] of [['quick-lost','臂章遺失'],['quick-transfer','離職/調職'],['quick-disabled','本月停用'],['quick-new','新進只領本期']]){
  const l=page.getByRole('button',{name:label,exact:true});
  promptQueue.push(label);await press(l);await page.waitForFunction(v=>document.querySelector('#lastMessage').textContent.includes(v),label);
  assert.equal(await row.locator('td').nth(4).innerText(),label);
  if(label==='離職/調職'||label==='本月停用')assert.equal(await page.locator('#sumEnabled').innerText(),'1');
  else assert.equal(await page.locator('#sumEnabled').innerText(),'2');
  if(label==='新進只領本期')assert.equal(await page.locator('#targetReturn').innerText(),'1');
 }
 promptQueue.push('本月新增');await press(page.getByRole('button',{name:'新進只領本期',exact:true}));
 assert.equal(await row.locator('td').nth(4).innerText(),'本月新增');
 // Reset confirmation and actual result are demonstrated only on the separate imported fixture.
 const reset=handoff.locator('#resetBtn');await press(reset);
 await handoff.waitForFunction(()=>document.querySelector('#lastMessage').textContent.includes('已清除'));
 assert.equal(await handoff.locator('#sumIssue').innerText(),'0');assert.equal(await handoff.locator('#sumReturn').innerText(),'0');assert.equal(await handoff.locator('#logTable tbody tr').count(),0);
 if(dest){assert.deepEqual(captures.flatMap(x=>x.controls).sort(),[...extraControlIds].sort());assert.equal(captures.length,Object.keys(extraGroups).length);writeFileSync(resolve(dest,device+'-capture.json'),JSON.stringify({appSha256,device,syntheticOnly:true,images:captures},null,2)+'\n');}
 console.log('Actual supplemental controls PASS',device,'20 exact controls, JSON handoff, undo/re-scan, four notes, search/filters and reset');
}
