import sys
from pathlib import Path
P=str(Path(__file__).resolve().parents[1])+'/'
sys.path.insert(0,P);__file__=P+'build_players.py'
src=open(__file__).read().split('# ---- skeleton')[0]
D,out=sys.argv[1:3];sys.argv=['x',D,out+'/tmp']
exec(src)
W=json.load(open(SRC/'rigs/default_weights.mhw'))['weights']
names=[];par=[];heads=[];tails=[]
keep=lambda b: not any(x in b for x in ('toe','eye','orbi','oris','levator','temporalis','special','risorius','tongue','jaw','orb','ocul','breast')) 
order=[]
def walk(b):
    order.append(b)
    for c,x in rig['bones'].items():
        if x['parent']==b: walk(c)
walk(next(b for b,x in rig['bones'].items() if not x['parent']))
own={}
for b in order:
    p=rig['bones'][b]['parent']
    if keep(b) and (p is None or own[p] in names):
        own[b]=b;names.append(b);par.append(-1 if p is None else names.index(own[p]))
        heads.append(OPEN[rig['joints'][b+'____head']].mean(0));tails.append(OPEN[rig['joints'][b+'____tail']].mean(0))
    else: own[b]=own[p]
w=np.zeros((NV,len(names)))
for b,r in W.items():
    if b in own:
        if not len(r): continue
        r=np.array(r);w[r[:,0].astype(int),names.index(own[b])]+=r[:,1]
w/=np.maximum(w.sum(1,keepdims=True),1e-9)
np.savez(out+'/mh.npz',v=OPEN,f=FV[in_group('body')],w=w.astype('f4'),par=par,heads=heads,tails=tails,names=names)
print(len(names),names)
