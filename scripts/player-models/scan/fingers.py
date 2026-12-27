# The middle line of every finger, from the tip to the web, on both bodies.
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
def graph(v,q):
    n=q.shape[1];e=np.concatenate([q[:,[i,(i+1)%n]] for i in range(n)]+([q[:,[0,2]],q[:,[1,3]]] if n==4 else []))
    e=e[e[:,0]!=e[:,1]];l=np.linalg.norm(v[e[:,0]]-v[e[:,1]],axis=1)
    return coo_matrix((np.maximum(l,1e-6),(e[:,0],e[:,1])),(len(v),)*2).tocsr()
def line(v,g,tip,half,most=.12):
    d=dijkstra(g,directed=False,indices=tip,limit=most)
    ds=np.arange(.008,most-half,.002);mid=[];rad=[];sets=[]
    for a in ds:
        i=np.where(abs(d-a)<half)[0]
        if len(i)<4: mid.append(mid[-1] if mid else v[tip]);rad.append(rad[-1] if rad else .008);sets.append(i);continue
        c=v[i].mean(0);mid.append(c);rad.append(np.linalg.norm(v[i]-c,axis=1).max());sets.append(i)
    rad=np.array(rad);base=np.median(rad[3:14]);w=np.where(rad>1.45*base)[0];w=w[w>10]
    web=w[0] if len(w) else len(ds)-1
    return ds,np.array(mid),rad,sets,web
