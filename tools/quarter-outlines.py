"""Locate the eight contiguous petal and centre subpaths of Hafs rub signs."""
import xml.etree.ElementTree as et,re
def nums(s):return list(map(float,re.findall(r'-?(?:\d*\.)?\d+(?:e-?\d+)?',s)))
def outlines(p):
 root=et.parse('app/src/main/assets/pages/hafs/%03d.svg'%p).getroot()
 a,b,c,d,tx,ty=nums(root[0].get('transform'))
 for gi,g in enumerate(root.find('.//*[@id="content"]')):
  ox,oy=nums(g.get('transform'))
  for path in g:
   x=y=0
   for i,s in enumerate(path.get('d').split('m')[1:]):
    pts=[]
    for cmd,val in re.findall('([a-df-zA-Z])([^a-df-zA-Z]*)','m'+s):
     ar=nums(val)
     if cmd=='z':x,y=start;continue
     for j in range(0,len(ar),{'m':2,'c':6,'l':2,'v':1,'h':1,'s':4}[cmd]):
      x+=0 if cmd=='v' else ar[j+{'m':0,'l':0,'c':4,'s':2,'h':0}[cmd]]
      y+=0 if cmd=='h' else ar[j+{'m':1,'l':1,'c':5,'s':3,'v':0}[cmd]]
      if cmd=='m' and j==0:start=(x,y)
      pts.append((a*(x+ox)+tx,d*(y+oy)+ty))
    xx,yy=zip(*pts)
    yield i,round((min(xx)+max(xx))/2,2),round((min(yy)+max(yy))/2,2),round(max(xx)-min(xx),2),round(max(yy)-min(yy),2),len(pts),s,gi,start

import json
from pathlib import Path
source=Path('app/src/main/assets/hizb.js').read_text(encoding='utf-8')
q=json.loads(source.split('const quarterStarts = ')[1].split(';')[0])
assert len(q)==240
out={}
for p in range(1,605):
 r=et.parse('app/src/main/assets/pages/hafs/%03d.svg'%p).getroot()
 ks=[x.get('surah')+':'+x.get('ayah') for x in r.findall('.//*[@class="ayahPolygon"]')]
 keys=[k for k in q if k in ks and not k.endswith(':1')]
 if not keys:continue
 rows=list(outlines(p))
 found=[]
 for idx,item in enumerate(rows):
  if item[5]!=5:continue
  group=rows[idx-4:idx+4]
  if len(group)==8 and all(abs(t[1]-item[1])<3.5 and abs(t[2]-item[2])<3.5 for t in group) and sum(1 for t in group if t[5]==10)>=6:
   found.append([group[0][0],*map(lambda n:round(n,4),group[0][-1]),item[1],item[2],group[0][-2]])
 assert len(found)==len(keys),(p,keys,found)
 for k,pos in zip(keys,sorted(found,key=lambda x:x[4])):out[k]=pos
assert len(out)==199
for pos in out.values():
 if not pos[-1]:pos.pop()
assert out==json.loads(source.split('const hafsStars = ')[1].split(';')[0])
print("Matched all 199 inline Hafs stars")
