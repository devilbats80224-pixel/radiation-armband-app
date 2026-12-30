// Genuine isolated OS file selection, with no interception of filechooser.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright';
const [home,out]=process.argv.slice(2);assert.ok(home&&out);
const downloads=join(home,'Documents','Public-Roster-Template');await mkdir(downloads,{recursive:true});await mkdir(out,{recursive:true});
const app=await readFile(new URL('../site/index.html',import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const record={schema:'radiation-actual-native-chooser-v1',appSHA:sha(app),publicPresetOnly:true,isolatedHome:true,noPrivateFiles:true,captures:[]};
const server=createServer((q,r)=>{if(q.url==='/'){r.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(app);}else{r.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const env={...process.env,HOME:home,XDG_CONFIG_HOME:join(home,'.config'),XDG_CACHE_HOME:join(home,'.cache'),XDG_DATA_HOME:join(home,'.local','share'),LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8'};
function cmd(program,...args){const p=spawnSync(program,args,{env,encoding:'utf8',timeout:15000});if(p.error||p.status!==0)throw Error(program+' failed: '+String(p.stderr??'').slice(0,200));return p.stdout.trim();}
const key=(...a)=>cmd('xdotool','key','--clearmodifiers',...a),wait=ms=>new Promise(r=>setTimeout(r,ms));
function active(){const id=cmd('xdotool','getactivewindow');return {id,title:cmd('xdotool','getwindowname',id),geometry:cmd('xdotool','getwindowgeometry','--shell',id)};}
async function modal(){for(let i=0;i<40;i++){try{const w=active();if(/select|choose|open|file/i.test(w.title)&&!/Chromium|Chrome|輻射臂章/i.test(w.title))return w;}catch{}await wait(200);}throw Error('Actual OS picker window did not activate');}
async function capture(name,w,kind){cmd('import','-window','root',join(out,name));const bytes=await readFile(join(out,name));const dims=[bytes.readUInt32BE(16),bytes.readUInt32BE(20)];assert.deepEqual(dims,[1440,1000]);record.captures.push({name,kind,sha256:sha(bytes),bytes:bytes.length,width:dims[0],height:dims[1],windowTitle:w.title,windowGeometry:w.geometry});}
let browser,context;try{
 browser=await chromium.launch({headless:false,env,args:['--no-first-run','--disable-default-apps','--disable-features=Translate','--start-maximized','--window-size=1440,1000']});
 context=await browser.newContext({viewport:null,locale:'en-US',serviceWorkers:'block',acceptDownloads:true});
 await context.route('**/*',r=>r.request().url().startsWith(origin)||/^(blob:|data:)/.test(r.request().url())?r.continue():r.abort());
 const page=await context.newPage();page.on('dialog',d=>d.accept());await page.goto(origin+'/');
 const headers=['單位','課別','工號','姓名','備註','本期領取','上期繳回','單月份條碼','雙月份條碼'];
 const workbook=Buffer.from(await page.evaluate(async h=>{const wb=new ExcelJS.Workbook();wb.addWorksheet('名單欄位').addRow(h);return Array.from(new Uint8Array(await wb.xlsx.writeBuffer()));},headers));
 const rosterPath=join(downloads,'radiation-roster-template.xlsx');await writeFile(rosterPath,workbook);
 record.actualTemplateSHA=sha(workbook);record.actualTemplateBytes=workbook.length;record.rosterRows=0;record.scanRows=0;record.headers=headers;
 async function pick(selector,path,stem){
  await page.bringToFront();void page.locator(selector).click().catch(()=>{});
  const w=await modal();record.realNativeChooser=true;await capture(stem+'-open.png',w,'native-open');
  key('ctrl+l');await wait(200);cmd('xdotool','type','--clearmodifiers','--delay','5',path);await wait(300);assert.equal(active().id,w.id);await capture(stem+'-selected.png',w,'native-file-path-entered');
  key('Return');await wait(900);
  if(active().id===w.id){const g=Object.fromEntries(w.geometry.split('\n').map(x=>x.split('=')));cmd('xdotool','mousemove',String(Number(g.X)+Number(g.WIDTH)-49),String(Number(g.Y)+Number(g.HEIGHT)-38),'click','1');}
 }
 await pick('#fileInput',rosterPath,'radiation-native-roster');
 await page.locator('#mappingSelectors').waitFor({state:'visible'});
 assert.equal(await page.locator('#rosterPreview tbody tr').count(),0);
 assert.deepEqual(await page.locator('#rosterPreview thead th').allTextContents().then(a=>a.map(x=>x.replace(/^\d+\.\s*/,''))),headers);
 record.actualRosterSelected=true;
 // App intentionally refuses JSON export without person records. Capture a
 // valid empty public schema state, not a real exported handoff or fake person.
 const state={header:headers,rows:[],rowStyles:[],colIdx:{},logData:[],scanHistory:[],ui:{},version:'v2'};
 const stateBytes=Buffer.from(JSON.stringify(state)),statePath=join(downloads,'radiation-empty-state-template.json');
 await writeFile(statePath,stateBytes);record.emptyStateTemplateSHA=sha(stateBytes);record.emptyStateNotActualExport=true;
 await pick('#importStateInput',statePath,'radiation-native-state');
 await page.waitForFunction(()=>document.querySelector('#lastMessage').textContent==='已成功載入作業狀態檔。');
 assert.equal(await page.locator('#rosterPreview tbody tr').count(),0);
 assert.equal(await page.locator('#logTable tbody tr').count(),0);
 record.actualStateSelected=true;record.actualStateLoaded=true;record.actualNoPeople=true;
 console.log('Actual native roster and empty public state template selected; exact headers, zero people and scans');
}finally{await context?.close();await browser?.close();await new Promise(r=>server.close(r));await writeFile(join(out,'receipt.json'),JSON.stringify(record,null,2)+'\n');}
