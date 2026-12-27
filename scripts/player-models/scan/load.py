# load.py in.obj out.npz : corners, uvs, quads
import sys,numpy as np
v=[];t=[];f=[];g=[];names=[]
for L in open(sys.argv[1],errors='replace'):
    k=L[:2]
    if k=='v ': v.append(L.split()[1:4])
    elif k=='vt': t.append(L.split()[1:3])
    elif k=='f ':
        q=[p.split('/')[:2] for p in L.split()[1:]]
        if len(q)==3:q.append(q[2])
        f.append(q)
v=np.array(v,'f8');t=np.array(t,'f8');f=np.array(f,'i4')-1
np.savez(sys.argv[2],v=v,t=t,f=f[...,0],ft=f[...,1])
print(v.shape,t.shape,f.shape,v.min(0),v.max(0),t.min(0),t.max(0))
