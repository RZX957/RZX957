"""Reduce to 1440x3120 and add one step of noise where it isn't pure black, so dark gradients don't band."""
import glob,os,numpy as np
from PIL import Image
rng=np.random.default_rng(7)
for f in sorted(glob.glob('wallpapers/*@2x.png')):
    a=np.asarray(Image.open(f).convert('RGB')).astype(np.float32)
    a=a.reshape(a.shape[0]//2,2,a.shape[1]//2,2,3).mean((1,3))
    n=rng.triangular(-1,0,1,a.shape[:2])[...,None]
    o=np.where(a.max(-1,keepdims=True)>0.75,a+n,0)
    out=f.replace('@2x',''); Image.fromarray(np.clip(np.rint(o),0,255).astype('uint8')).save(out,optimize=True)
    os.remove(f); print(out,o.shape,round(os.path.getsize(out)/1e6,1),'MB', 'pure black %.0f%%'%(100*(o.max(-1)<=0).mean()))
