"""Annotate immutable public roster screenshots, not actual person records."""
from pathlib import Path
from PIL import Image
import hashlib,json,html,re,runpy
root=Path(__file__).resolve().parents[1];p=root/'site/sop';assets=p/'images'
badge_positions=runpy.run_path(str(root/'checks/guide-annotation.py'))['badge_positions']
source=(p/'index.html').read_text()
actions={
'01-import':('選擇當月 Excel 名單檔','選檔後等待名單預覽及欄位對應出現。此公開範本只含欄名，沒有任何人員資料。'),
'02-mapping':('核對自動欄位對應','名單預覽正常就不必更改自動對應；有異常時才確認四個欄位。'),
'03-month':('選擇本期單月或雙月','確認選擇與現場本期實際發放批次一致，再選發放模式。'),
'04-issue':('選擇發放模式','先核對單／雙月份，再開始經核准的掃描作業。'),
'05-process':('掃碼後按處理掃描','這張公開畫面尚未輸入條碼；有正確名單與條碼時才執行。'),
'06-result-location':('查看掃描結果提示','確認系統提示後才進下一筆。此圖是零人員範本的提示位置。'),
'06-log-location':('查看掃描紀錄','核對最近一筆的結果是否正確。公開範本目前零筆。'),
'09-edit':('需要更正時查看條碼欄','載入真實授權名單後才可更正；保留原值並核對確認。'),
'09-edit-note':('核對備註欄','載入名單後才可修改對應人員的備註，不影響其他人。'),
'12-return-mode':('切換為繳回模式','確認現在是處理上期繳回，再掃描對應臂章。'),
'14-summary':('核對狀態總覽','公開欄位範本是零人員；下方原版歷史例示才是完成更換的統計。'),
'14-dashboard':('查看單位進度看板','確認各單位完成情況；這是零人員、無掃描的公開畫面。'),
'15-export':('按匯出完整結果 (.xlsx)','有已核對的授權名單時才輸出，保留原 Excel。零人員範本不會匯出人員。'),
'17-handoff-import':('選擇已收到的 JSON 交接檔','由系統開啟選檔視窗；匯入授權資料後核對名單與狀態。'),
'18-handoff-export':('按匯出作業狀態檔 (.json)','有已核對的人員資料才可匯出，檔案交由接班人選擇匯入。'),
'19-quick-note':('選擇快速備註組','僅針對最後一筆成功掃描的人員使用；本公開範本未執行。'),
'20-reset':('需要時才清除掃描狀態','此操作會清除記錄，務必先匯出備份並再次核對；本圖未按下。'),
'21-status-filter':('使用名單篩選與搜尋','只是查詢狀態，不會修改掃描紀錄。')
}
captures=[]
for f in ['capture.json','mobile-capture.json']:captures+=json.loads((assets/f).read_text())['images']
for d in ['desktop','mobile']:captures+=json.loads((root/'checks/sop-intent-receipt.json').read_text())['devices'][d]['images']
assert len(captures)==36
def baked_badge(im,box):
    l,t,w,h=box;W,H=im.size
    for size in (16,15,14,13,12):
        candidates=[]
        for y in range(t-size,t+h+1):
            for x in range(l-size,l+w+1):
                if not 0<=x<=W-size or not 0<=y<=H-size:continue
                tile=list(im.crop((x,y,x+size,y+size)).getdata())
                reds=sum(v in [(212,0,0),(225,0,0)] for v in tile)
                if not reds:continue
                # Existing red annotation pixels are not source UI glyphs.
                # All non-annotation pixels must be neutral light background.
                nonred=[v for v in tile if not(v[0]>150 and v[0]-v[1]>80 and v[0]-v[2]>80)]
                if any(min(v)<185 or max(v)-min(v)>45 for v in nonred):continue
                candidates.append((abs(x-l)+abs(y-t),x,y,reds))
        if candidates:
            _,x,y,reds=min(candidates);return (x,y,size,size),(0,0,0,0),reds
    raise ValueError('No valid original frame or blank tile for badge')
receipts=[];rules=[]
for e in captures:
    name=e['name'];stem=name.replace('mobile-','').removesuffix('.png');action,nxt=actions[stem]
    path=assets/name;raw=path.read_bytes();assert hashlib.sha256(raw).hexdigest()==e['sha256']
    im=Image.open(path).convert('RGB');W,H=im.size;assert [W,H]==[e['width'],e['height']]
    q=e.get('rect');bounds=(max(0,int(q['x'])-6),max(0,int(q['y'])-6),min(W,int(q['x']+q['width'])+7),min(H,int(q['y']+q['height'])+7)) if q else (0,0,W,H)
    xy=[(x,y) for y in range(bounds[1],bounds[3]) for x in range(bounds[0],bounds[2]) if im.getpixel((x,y)) in [(212,0,0),(225,0,0)]]
    assert len(xy)>100,name
    l,t,r,b=min(x for x,y in xy),min(y for x,y in xy),max(x for x,y in xy),max(y for x,y in xy)
    box=(l,t,r-l+1,b-t+1)
    try:
        [(badge,leader)]=badge_positions(path,[box]);reds=0
    except ValueError:
        badge,leader,reds=baked_badge(im,box)
    x,y,bw,bh=badge;lx,ly,lw,lh=leader
    id=name.removesuffix('.png')
    info={'file':name,'sha256':e['sha256'],'width':W,'height':H,'redFrame':list(box),'redPixelCount':len(xy),'badge':list(badge),'leader':list(leader),'badgeOverlapOriginalRedAnnotationPixels':reds,'action':action,'next':nxt}
    receipts.append(info)
    # Retain actual screenshot bytes/link; red numeral and Chinese instruction
    # are presentation-only overlays on the same picture frame.
    regex=rf'<a href="images/{re.escape(name)}"><img src="images/{re.escape(name)}"[^>]*></a>|<img src="images/{re.escape(name)}"[^>]*>'
    def wrap(m):
        lead=f'<span class="shot-leader" aria-hidden="true"></span>' if lw and lh else ''
        return f'<div class="shot-instruction">1 {html.escape(action)}</div><div class="shot-visual" data-annotation-id="{id}">{m.group()}{lead}<span class="shot-number" data-number="1" aria-label="紅框操作 1">1</span></div><p class="shot-next">{html.escape(nxt)}</p>'
    source,n=re.subn(regex,wrap,source,count=1);assert n==1,name
    rules.append(f'[data-annotation-id="{id}"] .shot-number{{left:{x/W*100:.6f}%;top:{y/H*100:.6f}%;width:{bw/W*100:.6f}%;height:{bh/H*100:.6f}%;font-size:clamp(8px,{12/W*100:.6f}cqw,12px)}}')
    if lw and lh:rules.append(f'[data-annotation-id="{id}"] .shot-leader{{left:{lx/W*100:.6f}%;top:{ly/H*100:.6f}%;width:{lw/W*100:.6f}%;height:{lh/H*100:.6f}%}}')
# Three verified historical process/aggregate illustrations are not interactive
# screenshots; retain source artwork/flows and explicitly label their purpose.
source=source.replace('<img class="original-flow-image" src="original/07_department_bag_sorting.png"','<div class="shot-instruction historical-desktop">依部門核對後分類裝袋（原版流程圖）</div><img class="original-flow-image" src="original/07_department_bag_sorting.png"')
source=source.replace('<img class="original-flow-image" src="original/11_cabinet_exchange_flow.png"','<div class="shot-instruction historical-desktop">按原版櫃位交換流程核對（原版流程圖）</div><img class="original-flow-image" src="original/11_cabinet_exchange_flow.png"')
source=source.replace('<img src="original/14_status_summary.png"','<div class="shot-instruction">核對四項統計（原版公開歷史實例）</div><img src="original/14_status_summary.png"')
(p/'index.html').write_text(source)
css=(p/'guide.css').read_text()
css+='\n/* Exact public capture red action annotations. */\n.shot-instruction{color:#b70019;font-weight:750;font-size:1rem;line-height:1.45;padding:.5rem .6rem;border:2px solid #b70019;border-bottom:0;border-radius:8px 8px 0 0;background:#fff;overflow-wrap:anywhere}.shot-visual{position:relative;container-type:inline-size;max-width:100%;margin:auto}.shot-visual>a{display:block}.shot-visual img{display:block!important;width:100%!important;height:auto!important}.shot-number,.shot-leader{position:absolute;pointer-events:none;background:#b70019}.shot-number{display:grid;place-items:center;color:#fff;border:1px solid white;border-radius:3px;font-weight:800;box-sizing:border-box;line-height:1}.shot-next{margin:.35rem 0 .9rem;font-size:.93rem;line-height:1.45;color:#29455e}.device-screen.mobile .shot-visual,.device-screen.mobile .shot-instruction,.device-screen.mobile .shot-next{max-width:390px;margin-inline:auto}.historical-result .shot-instruction{margin-top:4px}@media screen and (max-width:760px){.historical-desktop{display:none}}\n'
css+='\n'.join(rules)+'\n';(p/'guide.css').write_text(css)
(assets/'red-action-receipt.json').write_text(json.dumps({'schema':'radiation-public-red-action-v1','sourceAppSHA':hashlib.sha256((root/'site/index.html').read_bytes()).hexdigest(),'noNewPersonOrScanData':True,'images':receipts},ensure_ascii=False,indent=2)+'\n')
print('actual immutable captures',len(receipts))
