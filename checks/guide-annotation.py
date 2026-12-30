"""Place a badge on/next to its own red outline, only over blank source pixels."""
from PIL import Image
SIZE=16
def intersects(a,b,pad=0):
    x,y,w,h=a;u,v,W,H=b
    return x<u+W+pad and x+w>u-pad and y<v+H+pad and y+h>v-pad

def badge_positions(path,rects):
    for size in (16,15,14,13,12):
        try:return _badge_positions(path,rects,size)
        except ValueError as err:last=err
    raise last

def _badge_positions(path,rects,SIZE):
    with Image.open(path) as opened:
        im=opened.convert('RGB')
    width,height=im.size
    placed=[];leaders=[]
    for k,(x,y,w,h) in enumerate(rects):
        positions=set()
        # Keep badge physically contiguous with its own outline. Search every
        # 2px of the perimeter or its immediately adjacent blank area.
        for i in range(x-1,x+w-SIZE+2,2):
            for j in (y-SIZE,y-4,y+h-SIZE+4,y+h):
                positions.add((i,j))
        for j in range(y-1,y+h-SIZE+2,2):
            for i in (x-SIZE,x-4,x+w-SIZE+4,x+w):
                positions.add((i,j))
        # The empty margin of the actual control is also safe when the
        # full label/operation content remains untouched.
        for i in range(x+2,x+w-SIZE-1,2):
            for j in range(y+2,y+h-SIZE-1,2):
                positions.add((i,j))
        for j in range(y+4,y+h-SIZE-2,3):
            for i in (x+4,x+w-SIZE-4):
                positions.add((i,j))
        # Small controls: use the adjacent side rather than obscuring them.
        positions.update(((x-SIZE,y),(x+w,y),(x,y-SIZE),(x,y+h)))
        for d in (2,4,7,10,14,20,28):
            for i in range(x-1,x+w-SIZE+2,3):
                positions.add((i,y-SIZE-d));positions.add((i,y+h+d))
            for j in range(y-1,y+h-SIZE+2,3):
                positions.add((x-SIZE-d,j));positions.add((x+w+d,j))
            # Tiny source controls (e.g. checkbox or crop handle): center the
            # badge on their actual axis beyond the edge.
            positions.update(((x+(w-SIZE)//2,y-SIZE-d),(x+(w-SIZE)//2,y+h+d),(x-SIZE-d,y+(h-SIZE)//2),(x+w+d,y+(h-SIZE)//2)))
        valid=[]
        for i,j in positions:
            rect=(i,j,SIZE,SIZE)
            if i<0 or j<0 or i+SIZE>width or j+SIZE>height:continue
            if any(intersects(rect,r,1) for l,r in enumerate(rects) if l!=k):continue
            if any(intersects(rect,r,2) for r in placed+leaders if r[2] and r[3]):continue
            tile=im.crop((i,j,i+SIZE,j+SIZE))
            ranges=[hi-lo for lo,hi in tile.getextrema()]
            # Avoid text and icons, not merely other numbered boxes. Reject
            # nonuniform candidate surfaces; no silent arbitrary fallback.
            contrast=max(ranges)
            # Neutral pale surfaces may cross a faint card border without
            # touching a glyph or icon. Dark/colored ink still rejects.
            if contrast>35 and not (min(lo for lo,_ in tile.getextrema())>=210 and contrast<=60):continue
            overlap=intersects(rect,(x,y,w,h))
            leader=(0,0,0,0)
            if i+SIZE<x and j<y+h and j+SIZE>y:
                yy=max(y,min(y+h-1,j+SIZE//2));leader=(i+SIZE,yy,x-i-SIZE,2)
            elif i>x+w and j<y+h and j+SIZE>y:
                yy=max(y,min(y+h-1,j+SIZE//2));leader=(x+w,yy,i-x-w,2)
            elif j+SIZE<y and i<x+w and i+SIZE>x:
                xx=max(x,min(x+w-1,i+SIZE//2));leader=(xx,j+SIZE,2,y-j-SIZE)
            elif j>y+h and i<x+w and i+SIZE>x:
                xx=max(x,min(x+w-1,i+SIZE//2));leader=(xx,y+h,2,j-y-h)
            elif not overlap and not (i+SIZE==x or i==x+w or j+SIZE==y or j==y+h):
                continue
            if leader[2] and leader[3]:
                lx,ly,lw,lh=leader
                if any(intersects(leader,r,1) for l,r in enumerate(rects) if l!=k) or any(intersects(leader,r,2) for r in placed+leaders if r[2] and r[3]):continue
                # Check a padded actual source strip as well as the red leader.
                # This rejects crossing the anti-aliased edge of a glyph even
                # when a 2px centerline by chance has a pale gap.
                strip=im.crop((max(0,lx-3),max(0,ly-3),min(width,lx+lw+3),min(height,ly+lh+3)))
                ink=strip.getextrema();spread=max(hi-lo for lo,hi in ink)
                # A modal's flat neutral frame edge is not text. Permit
                # only an actual light neutral perpendicular gradient with
                # uniform cross-sections; any glyph/icon texture rejects.
                if spread>45 and not (min(lo for lo,_ in ink)>=180 and spread<=75):
                    if min(lo for lo,_ in ink)<90 or any(max(pixel)-min(pixel)>60 for pixel in strip.getdata()):continue
                    groups=[strip.crop((u,0,u+1,strip.height)) for u in range(strip.width)] if lw>lh else [strip.crop((0,v,strip.width,v+1)) for v in range(strip.height)]
                    if any(max(hi-lo for lo,hi in section.getextrema())>10 for section in groups):continue
                    levels=[sum(lo+hi for lo,hi in section.getextrema())/6 for section in groups]
                    rise=all(b>=a-15 for a,b in zip(levels,levels[1:]));fall=all(b<=a+15 for a,b in zip(levels,levels[1:]))
                    if not(rise or fall):continue
            distance=abs(i-x)+abs(j-y)
            valid.append((overlap, bool(leader[2]),contrast,distance,i,j,leader))
        if not valid:
            raise ValueError(f'no blank badge placement: {path.name} control {k+1}')
        _,_,_,_,i,j,leader=min(valid)
        placed.append((i,j,SIZE,SIZE))
        leaders.append(leader)
    return list(zip(placed,leaders))
