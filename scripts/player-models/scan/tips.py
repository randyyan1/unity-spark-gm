import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra,connected_components
Image.MAX_IMAGE_PIXELS=None
import sys
d=np.load('l3.npz');v,f,t,ft=d['v'],d['f'],d['t'],d['ft']
im=Image.open(sys.argv[1]);im.draft('RGB',(4096,4096));T=np.asarray(im.convert('RGB')).astype(float)/255
vt=np.zeros((len(v),2));vt[f.ravel()]=t[ft.ravel()]
c=T[np.clip(((1-vt[:,1])*4096).astype(int),0,4095),np.clip((vt[:,0]*4096).astype(int),0,4095)]
skin=(c[:,0]>c[:,2]*1.15)&(c.mean(1)>.25)&(v[:,0]>.22)&(v[:,1]<1.3)
e=np.concatenate([f[:,[i,(i+1)%4]] for i in range(4)]);e=e[skin[e].all(1)]
g=coo_matrix((np.linalg.norm(v[e[:,0]]-v[e[:,1]],axis=1)+1e-9,(e[:,0],e[:,1])),(len(v),)*2).tocsr()
n,l=connected_components(g,False);b=np.bincount(l[skin]).argmax();arm=l==b
print('arm',arm.sum(),v[arm].min(0),v[arm].max(0))
top=np.where(arm)[0][v[arm][:,1].argmax()];D=dijkstra(g,False,top);n_=(g+g.T).tocsr()
near=dijkstra(g,False,np.where(arm)[0][:1])
tip=[]
for i in np.where(arm&np.isfinite(D))[0]:
    j=n_.indices[n_.indptr[i]:n_.indptr[i+1]]
    if D[i]>=D[j].max() and D[i]>.2: tip.append(i)
print([(i,round(D[i],3),v[i].round(3).tolist()) for i in tip])
np.savez('out/arm.npz',arm=arm,D=D,vt=vt,c=c)
