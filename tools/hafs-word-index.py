"""Generate a compact map into existing Hafs paths using verified Quran SVG Elements v2 word groups.

Usage: python tools/hafs-word-index.py <directory of 604 extracted SVG files>
Release v2.0.1 words archive SHA-256
edfeb4a55963cd4da357b9b9f2734551933e2b73ce1b7acea00d6eec258c268b

Page payload starts with verse count and word counts per verse. Each following
11-byte record identifies original path, local word (0 for decorations), byte
offset, x and y in thousandths. Preserve every original contour and winding.
"""
import base64, re, struct, sys, json
import xml.etree.ElementTree as ET
from pathlib import Path
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
num=r'-?[0-9.]+(?:e-?\d+)?'
move=re.compile(f'({num}) ?({num})')
numbers=re.compile(num)
cmd=re.compile('([clzhsv])([^clzhsv]*)')
def split(d):
    m=move.match(d)
    rest=d[m.end():].strip()
    return ('l'+rest if rest and not rest[0].isalpha() else rest),m
def endpoint(t,x,y):
    a,b=x,y
    for op,s in cmd.findall(t):
        if op=='z':x,y=a,b;continue
        v=list(map(float,numbers.findall(s)))
        if op=='h':x+=sum(v)
        elif op=='v':y+=sum(v)
        else:
            width={'c':6,'l':2,'s':4}[op]
            assert len(v)%width==0
            x+=sum(v[width-2::width]);y+=sum(v[width-1::width])
    return x,y
def page(f):
    n=int(f.stem)
    words=ET.parse(f).findall('.//*[@data-w]')
    paths=ET.parse('app/src/main/assets/pages/hafs/'+f.name).find('.//*[@id="content"]').findall('.//*[@d]')
    slots=defaultdict(list)
    # The reference counts لو and ما separately in 15:7. The SVG
    # has a shared group, with two independent sets of contours.
    split_word=next((j for j,w in enumerate(words) if w.get('data-word-key')=='15:7:1'),len(words))
    for i,w in enumerate(words):
        for part in w:
            for m in re.finditer('([Mm])([^mM]*)',part.get('d')):
                k,p=split(m[2])
                index=i+int(i>split_word or (i==split_word and float(move.match(part.get('d')[1:])[1])<10))
                slots[k].append((index,m[1],float(p[1]),float(p[2])))
    runs=bytearray()
    present=set()
    for j,path in enumerate(paths):
        raw=path.get('d')
        last=-2
        x=y=0
        for seg in re.finditer('m([^m]*)',raw):
            piece,m=split(seg[1])
            opts=slots.get(piece,[])
            x+=float(m[1]);y+=float(m[2])
            opt=next((o for o in opts if o[0]==last),None) or next((o for o in opts if o[1]=='M' and abs(x-o[2])+abs(y-o[3])<.003),None) or (opts[0] if opts else None)
            i=opt[0] if opt else -1
            # 17 and 144 have individually translated SVG paths.
            if n not in (17,144) and opt and opt[1]=='M':assert abs(x-opt[2])+abs(y-opt[3])<.01,(n,i,x,y,opt)
            if i!=last:
                a,b=round(x*1000),round(y*1000)
                runs+=struct.pack('<BB',j,i+1)+seg.start().to_bytes(3,'little')+a.to_bytes(3,'little',signed=True)+b.to_bytes(3,'little',signed=True)
                last=i
                if i>=0:present.add(i)
            x,y=endpoint(piece,x,y)
    count=len(words)+int(n==262)
    assert present==set(range(count)),(n,count,present)
    keys=[x.get('data-word-key').rsplit(':',1)[0] for x in words]
    if n==262:keys.insert(split_word,'15:7')
    counts=[keys.count(k) for k in dict.fromkeys(keys)]
    runs=bytes([len(counts),*counts])+runs
    return base64.b64encode(runs).decode()
if __name__=='__main__':
    files=sorted(Path(sys.argv[1]).glob('*.svg'))
    with ProcessPoolExecutor(4) as pool:
        result=list(pool.map(page,files))
    assert len(result)==604
    target=Path('app/src/main/assets/print-data.js')
    src=target.read_text('utf8').split('// Hafs contour index')[0].rstrip()
    target.write_text(src+'\n// Hafs contour index from Quran SVG Elements v2.0.1; see SOURCES.txt\nconst hafsContourIndex=[\n'+',\n'.join(json.dumps(x) for x in ['']+result)+'\n];\n','utf8')
