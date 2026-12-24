"""One-off: pulls the artwork out of the saved design files."""
import re,sys,json
base=sys.argv[1]
def svg(f): return re.search(r'<svg viewBox="0 0 412 892".*?</svg>',open(f'{base}/{f}.dc.html').read(),re.S).group(0)
def clean(s): return re.sub(r' style="position: absolute; left: 0; top: 0(; opacity: 0.5)?"','',s,count=1).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice" ',1)
bz=clean(svg('Berserker'))
open('src/berserker.svg','w').write(bz)
title='<text x="213" y="845" text-anchor="middle" font-family="Barlow Condensed, sans-serif" font-weight="800" font-size="30" letter-spacing="15" fill="#FF4A5A">BERSERKER</text></svg>'
open('src/berserker-title.svg','w').write(bz.replace('</svg>',title))
sun=clean(svg('Main')); open('src/red-sun.svg','w').write(sun)
open('src/red-sun-dim.svg','w').write(sun.replace('</svg>','<rect width="412" height="892" fill="#000" fill-opacity=".55"/></svg>'))
h=open(f'{base}/Home.dc.html').read(); out=[]
for m in re.finditer(r'<button( aria-label="(\w+)")? class="cell"><div class="ic( hot)?"><svg class="g" viewBox="0 0 24 24">(.*?)</svg></div>(\w*)</button>',h):
    out.append([m.group(2) or m.group(5),m.group(4),bool(m.group(3))])
json.dump(out,open('src/icons.json','w'),indent=0); print(len(out),[o[0] for o in out])
