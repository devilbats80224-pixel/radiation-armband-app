"""Place plain red instructions adjacent to real source controls, not as top legend.
The source screenshot is unchanged. Only unused source UI background is covered.
If the actual viewport is too crowded, expand the nearest edge of the canvas;
the original image and all control coordinates remain a single intact plane.
"""
from PIL import Image
import numpy as np,unicodedata,html
def inter(a,b,pad=0):
 x,y,w,h=a;u,v,A,B=b
 return x<u+A+pad and x+w>u-pad and y<v+B+pad and y+h>v-pad
def plan(path,rects,texts,extras=()):
 im=np.array(Image.open(path).convert('RGB'));H,W,_=im.shape
 # Any dark or saturated pixel may be a glyph, button, or icon; avoid it.
 # Permit neutral off-white/pale backgrounds and flat tinted card areas only.
 bad=(im.min(axis=2)<205)|(im.max(axis=2).astype('int16')-im.min(axis=2)>50)
 summed=np.pad(bad.astype('int32'),((1,0),(1,0))).cumsum(0).cumsum(1)
 def blank(x,y,w,h):
  return 0<=x<=W-w and 0<=y<=H-h and summed[y+h,x+w]-summed[y,x+w]-summed[y+h,x]+summed[y,x]==0
 blocked=list(rects)+list(extras);placed=[];font=15 if W<=430 else 17
 def tw(t):
  return int(sum(1 if unicodedata.east_asian_width(c) in ('W','F','A') else .58 for c in t)*font+8)
 for k,(r,txt) in enumerate(zip(rects,texts),1):
  x,y,w,h=r; label=f'{k} {txt}';width=tw(label);height=font+6
  candidates=[]
  for g in [2,4,6,8,12,16,20,26,34,45,58]:
   # Search nearest point along the actual frame edge; prefer centered
   # alignment only on equal distance; never intersect any source control.
   for xx in range(max(1,x-width+3),min(W-width,x+w-3)+1,3):
    candidates.extend([(xx,y-height-g,width,height,g,'top'),(xx,y+h+g,width,height,g,'bottom')])
   for yy in range(max(1,y-height+3),min(H-height,y+h-3)+1,3):
    candidates.extend([(x-width-g,yy,width,height,g,'left'),(x+w+g,yy,width,height,g,'right')])
  valid=[]
  for a,b,c,d,g,side in candidates:
   rr=(a,b,c,d)
   if any(inter(rr,q,1) for q in blocked+placed) or not blank(a,b,c,d):continue
   # Find closest alignment. The label itself serves as local annotation.
   valid.append((g,abs(a-x)+abs(b-y),rr,side))
  if valid:
   g,_,rr,side=min(valid);mode='blank'
  else:
   # True no-room case. Add only required outer margin at nearest edge.
   # Position adjacent along the real corresponding frame axis; never
   # cover the image. Existing original red number stays on its frame.
   options=[]
   for side,dist in [('left',x),('right',W-x-w),('top',y),('bottom',H-y-h)]:
    if side in ('left','right'):
     for dy in [0,*range(2,150,2),*range(-2,-150,-2)]:
      yy=max(0,min(H-height,y+(h-height)//2+dy));a=-width-4 if side=='left' else W+4;rr=(a,yy,width,height)
      if not any(inter(rr,q,3) for q in placed):options.append((dist+abs(dy),dist,rr,side));break
    else:
     for dx in [0,*range(2,300,2),*range(-2,-300,-2)]:
      xx=max(0,min(W-width,x+(w-width)//2+dx));b=-height-4 if side=='top' else H+4;rr=(xx,b,width,height)
      if not any(inter(rr,q,3) for q in placed):options.append((dist+abs(dx),dist,rr,side));break
   _,g,rr,side=min(options);mode='margin'
  placed.append(rr)
  # avoid covering real UI with any connector; only use clean narrow gap.
  # existing red number on original frame remains the reliable correspondence.
  yield {'label':label,'rect':rr,'sourceRect':r,'side':side,'gap':g,'mode':mode,'font':font}
def plane(path,rects,texts,extras=()):
 im=Image.open(path);W,H=im.size
 rows=list(plan(path,rects,texts,extras));L=max(0,-min(r['rect'][0] for r in rows));T=max(0,-min(r['rect'][1] for r in rows));R=max(0,max(r['rect'][0]+r['rect'][2]-W for r in rows));B=max(0,max(r['rect'][1]+r['rect'][3]-H for r in rows))
 # Preserve original image dimensions; any external margin is addition only.
 PW=W+L+R;PH=H+T+B
 def pct(r):
  x,y,w,h=r;return f'left:{(x+L)/PW*100:.6f}%;top:{(y+T)/PH*100:.6f}%;width:{w/PW*100:.6f}%;height:{h/PH*100:.6f}%'
 style=f'max-width:{PW}px;aspect-ratio:{PW}/{PH}'
 sourceStyle=pct((0,0,W,H))
 labels=''.join(f'<span class="local-red-action" data-number="{i}" data-mode="{r["mode"]}" data-action-rect="{",".join(map(str,r["rect"]))}" data-source-rect="{",".join(map(str,r["sourceRect"]))}" style="{pct(r["rect"])};font-size:{r["font"]/PW*100:.6f}cqw">{html.escape(r["label"])}</span>' for i,r in enumerate(rows,1))
 return style,sourceStyle,labels,rows,[L,T,R,B]
