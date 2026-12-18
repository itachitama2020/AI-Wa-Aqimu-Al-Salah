"""Generate the two independent, indexed, gzip-per-page DigitalKhatt downloads.
Run classic-layout.cjs first. See SOURCES.txt for the exact input revisions.
"""
from pathlib import Path
import functools, gzip, hashlib, json, re, struct, sys
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen

root = Path(sys.argv[1])
assets = Path(__file__).resolve().parents[1]/"app/src/main/assets"
pages = json.loads((root/"classic.json").read_text(encoding="utf8"))
quran = json.loads((assets/"quran.js").read_text(encoding="utf8").split("=",1)[1].strip()[:-1])
fontfile = root/"oldmadina.otf"
font = hb.Font(hb.Face(fontfile.read_bytes()))
tt = TTFont(fontfile)
glyphs = tt.getGlyphSet()
layers = tt["COLR"].ColorLayers
assert len(pages)==604 and tt["head"].unitsPerEm==1000
palette = dict(tafkim="#006694",green="#09b000",lgray="#a3a5a5",lkalkala="#2fadff",
               red1="#ce9e00",red2="#ff7b00",red3="#bd006c",red4="#b50000")
@functools.cache
def outline(name):
    pen = SVGPathPen(glyphs,ntos=lambda n:str(round(n)))
    glyphs[name].draw(pen)
    return pen.getCommands()

def shape(text,colors,offset):
    buf=hb.Buffer()
    buf.add_str(text)
    buf.direction="rtl"
    buf.script="Arab"
    buf.language="ar"
    buf.cluster_level=hb.BufferClusterLevel.CHARACTERS
    hb.shape(font,buf)
    x=0
    paths=[]
    left=right=0
    for g,pos in zip(buf.glyph_infos,buf.glyph_positions):
        assert g.codepoint,(text,g.cluster)
        name=tt.getGlyphName(g.codepoint)
        posx=x+pos.x_offset
        x+=pos.x_advance
        box=font.get_glyph_extents(g.codepoint)
        if not box.width: continue
        left=min(left,posx+box.x_bearing)
        right=max(right,posx+box.x_bearing+box.width)
        color=palette.get(colors.get(str(offset+g.cluster)),"var(--ink)")
        data=' data-flower="1"' if name=="uni06DE" else ''
        shapes=[(name,color)]
        if name in layers:
            shapes=[(layer.name,"var(--ink)" if layer.colorID==65535 else "#%02x%02x%02x"%tuple(tt["CPAL"].palettes[0][layer.colorID])[:3][::-1]) for layer in layers[name]]
        for layer,fill in shapes:
            d=outline(layer)
            if d:
                paths.append(f'<path{data} fill="{fill}" transform="translate({posx} {pos.y_offset})" d="{d}"/>')
    assert paths,text
    return left,max(x,right)-left,''.join(paths)

def package(name):
    chunks=[2420]
    file=root/(name+".pack")
    with file.open("wb") as out:
        out.seek(2420)
        for p in range(1,605):
            svg=(assets/f"pages/{name}/{p:03d}.svg").read_bytes()
            out.write(gzip.compress(svg,6,mtime=0))
            chunks.append(out.tell())
        out.seek(0)
        out.write(struct.pack(">605I",*chunks))
    with file.open("rb") as stream:
        print(file.name,file.stat().st_size,hashlib.file_digest(stream,"sha256").hexdigest())

for name in ("classic","classic-color"):
    (assets/"pages"/name).mkdir(exist_ok=True,parents=True)
s=a=0
counts={}
breaks=[]
limits=[]
row=last=limit=0
minimum=.020
for n,page in enumerate(pages,1):
    content=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 345 550" data-classic="1">']
    breaks.append(len(counts))
    for j,(line,info,colors) in enumerate(page):
        kind=info['lineType']
        if kind==1:
            s+=1
            a=1
        baseline=281+(j-(len(page)-1)/2)*36
        items=[]
        nonempty=False
        for match in re.finditer(r'\S+',line):
            text=match[0]
            key=f"{s}:{a}"
            attributes=f'data-word-verse="{key}"'
            if kind:
                attributes=f'data-heading="{"title" if kind==1 else "basmala"}" data-chapter="{s}"'
            elif "۝" in text:
                assert int(re.search(r'\d+',text)[0])==a and key in counts,(n,key,text)
                a+=1
                limits.append(limit)
                last=row
                limit=0
            elif text=="۞":
                attributes=f'data-sign="{key}"'
            else:
                if not nonempty:row+=1
                nonempty=True
                counts[key]=counts.get(key,0)+1
                if row<=last+1:limit+=1
            items.append((attributes,*shape(text,colors if not kind else {},match.start())))
        width=sum(w for _,_,w,_ in items)
        spaces=len(items)-1
        target=323 if n>2 else max(180,323*info["lineWidthRatio"])
        # Honor the original line breaks. Use optical bearings so adjacent
        # words do not touch even when a mark overhangs the advance.
        scale=min(.020,target/(width+spaces*155))
        minimum=min(scale,minimum)
        gap=min(3.8 if kind else 8.0,(target-width*scale)/max(1,spaces))
        span=width*scale+gap*spaces
        x=(345+span)/2
        if kind==1:
            for side in (1,-1):
                start=172.5+side*(span/2+12)
                end=172.5+side*144
                content.append(f'<g data-ornament="1" transform="translate(0 {baseline})"><path fill="var(--accent)" d="M{start:.2f} -6l{side*3} -2L{end} -6l{start+side*3-end:.2f} 2Z"/></g>')
        for attrs,left,w,paths in items:
            x-=w*scale
            content.append(f'<g {attrs} transform="translate({x-left*scale:.3f} {baseline}) scale({scale:.7f} {-scale:.7f})">{paths}</g>')
            x-=gap
    content.append('</svg>')
    colored=''.join(content)
    regular=re.sub('fill="(?:'+'|'.join(palette.values())+')"','fill="var(--ink)"',colored)
    for name,data in (("classic",regular),("classic-color",colored)):
        (assets/f"pages/{name}/{n:03d}.svg").write_bytes(data.encode())
    if n%100==0:print(n,minimum,flush=True)
assert list(counts)==list(quran["verses"]) and sum(counts.values())==77433 and len(limits)==6236
for key,text in quran["verses"].items():
    count=sum(any(c.isalpha() for c in w) for w in text.split())
    count-=4*(key.endswith(":1") and key not in ("1:1","9:1"))
    count+=int(key in ("2:181","8:6","13:37"))
    assert count==counts[key],key
breaks.append(len(counts))
(assets/"classic.js").write_text("// Generated by tools/classic-pages.py\nconst classicBreaks="+json.dumps(breaks,separators=(',',':'))+";\nconst classicLimits=new Uint8Array("+json.dumps(limits,separators=(',',':'))+");\n",encoding="utf8",newline="\n")
for name in ("classic","classic-color"):package(name)
