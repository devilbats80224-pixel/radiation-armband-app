from pathlib import Path
import re,runpy,json
root=Path(__file__).resolve().parents[1];sop=root/'site/sop';p=sop/'index.html';s=p.read_text();plane=runpy.run_path(str(root/'checks/adjacent-callouts.py'))['plane'];results=[];rules=[]
receipts={r['file']:r for r in json.loads((sop/'images/red-action-receipt.json').read_text())['images']}
def transform(m):
 text,visual=m[1],m[2];name=re.search(r'<img src="([^"]+)"',visual)[1];path=sop/name;filename=path.name
 if filename in receipts:
  r=receipts[filename];rects=[r['redFrame']];extras=[r['badge']]+([r['leader']] if any(r['leader']) else []);texts=[r['action'].replace('選擇已收到的 JSON 交接檔','選 JSON 交接檔')]
 else:
  rects=[tuple(map(int,v.split(','))) for v in re.findall(r'data-native-rect="([^"]+)"',visual)];extras=[]
  texts=[re.sub(r'^\d+ ','',q) for q in text.split('；')]
  if filename.endswith('roster-open.png'):texts=['找到名單保存位置']
  if filename.endswith('state-open.png'):texts=['找到 JSON 交接檔']
 assert len(texts)==len(rects),(name,texts,rects)
 style,sourceStyle,labels,rows,margin=plane(path,rects,texts,extras);key=f'local-{len(results)+1}'
 rules.extend([f'[data-local-plane="{key}"]{{{style}}}',f'[data-local-plane="{key}"]>:first-child{{{sourceStyle}}}'])
 def local_label(m):
  number=m[1];rules.append(f'[data-local-plane="{key}"]>.local-red-action[data-number="{number}"]{{{m[2]}}}');return m[0].replace(' style="'+m[2]+'"','')
 labels=re.sub(r'<span class="local-red-action" data-number="([^"]+)"[^>]*? style="([^"]+)"',local_label,labels)
 results.append({'file':name,'rows':rows,'margin':margin})
 return f'<div class="local-callout-plane" data-local-plane="{key}">{visual}{labels}</div>'
s,n=re.subn(r'<div class="shot-instruction">([^<]+)</div>(<div class="(?:shot-visual|native-picker-capture)"[^>]*>.*?</div>)',transform,s,flags=re.S);assert n==40,n
s=s.replace('<div class="shot-instruction">核對四項統計（原版公開歷史實例）</div>','');p.write_text(s);css=sop/'guide.css';v=css.read_text();v+='\n.local-callout-plane{position:relative;width:100%;margin:auto;container-type:inline-size;background:#fff;isolation:isolate}.local-callout-plane>.shot-visual,.local-callout-plane>.native-picker-capture{position:absolute;margin:0;max-width:none}.local-red-action{position:absolute;display:flex;align-items:center;color:#b70019;font-weight:800;line-height:1;white-space:nowrap;z-index:3;pointer-events:none;background:transparent}.local-red-action[data-mode="margin"]{background:white}\n';css.write_text(v+'\n'+'\n'.join(rules)+'\n')
(sop/'images/adjacent-callout-receipt.json').write_text(json.dumps({'schema':'adjacent-source-control-v1','images':results},ensure_ascii=False,indent=2)+'\n')
print('screens',n,'labels',sum(len(x['rows']) for x in results),'margins',[(x['file'],x['margin']) for x in results if any(x['margin'])])
