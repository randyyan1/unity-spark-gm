# out/rest.npz -> the points the sculpt moves on MakeHuman's body and everything round it (dm), as build_players.py adds them.
import sys,re,json
from pathlib import Path
P=str(Path(__file__).resolve().parents[1])+'/'
import os;S=os.path.join(os.path.dirname(os.path.abspath(__file__)),'')
src=open(P+'build_players.py').read().split('# ---- skeleton')[0]
D=sys.argv[1];sys.argv=['x',D,S+'out/tmp'];sys.path.insert(0,P);__file__=P+'build_players.py'
src=re.sub(r"SCULPT = .*","SCULPT = np.zeros((NV, 3))",src)
exec(src)
r=np.load(S+'out/rest.npz');ids=r['ids'];d=(r['rest']-r['V'])*10;V=r['V']*10
assert abs(OPEN[ids]-V).max()<1e-3,abs(OPEN[ids]-V).max()
f=np.load(S+'out/fit.npz')
m=np.load(S+'out/mh.npz',allow_pickle=True);names=[str(x) for x in m['names']];W=m['w'][ids]
neck,head=[OPEN[rig['joints'][b+'____head']].mean(0) for b in ('neck01','head')]
st=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
# The head keeps its own shape, so every face stays who he is. The neck runs into it under the jaw.
hold=W[:,[names.index('head')]].sum(1)
y=V[:,1]-(V[:,2]-neck[2])*.35
print('neck',neck,'head',head,'delta at head',np.abs(d[hold>.9]).max(),np.linalg.norm(d,axis=1)[hold>.9].mean())
k=(1-st(neck[1]+.35,neck[1]+1.0,y))*(1-hold)
feet=W[:,[i for i,n in enumerate(names) if n.startswith(('foot'))]].sum(1)
d=d*k[:,None]
# The sculpt is a bodybuilder's lower half. Ballplayers are narrow in the hips and long in the thigh.
new=V+d
hipj=OPEN[rig['joints']['upperleg01.L____head']].mean(0);kneej=OPEN[rig['joints']['lowerleg01.L____head']].mean(0)
leg=W[:,[i for i,n in enumerate(names) if n.startswith('upperleg')]].sum(1)
for sd in (1,-1):
    a,b=hipj*[sd,1,1],kneej*[sd,1,1];u=(new-a)@(b-a)/((b-a)@(b-a));ax=a+(b-a)*np.clip(u,-.2,1)[:,None]
    mine=(new[:,0]*sd>0);thin=.10*st(-.15,.2,u)*(1-st(.55,.95,u))*leg*mine
    new=ax+(new-ax)*(1-thin)[:,None] if 0 else new-(new-ax)*thin[:,None]
wide=.07*st(hipj[1]-1.6,hipj[1]-.3,new[:,1])*(1-st(hipj[1]+.6,hipj[1]+2.2,new[:,1]))*(1-W[:,[i for i,n in enumerate(names) if n.startswith(('clav','should','upperarm','lowerarm','wrist','finger','metac'))]].sum(1))
new[:,0]*=1-wide
d=new-V
out=np.zeros((NV,3));out[ids]=d
rest_ids=np.setdiff1d(np.arange(NV),ids)
jv=set()
for a in rig['joints'].values(): jv|=set(a)
jv=np.array(sorted(jv-set(ids)))
others=np.setdiff1d(rest_ids,jv)
t=cKDTree(V);far,i=t.query(OPEN[others],24);w=1/(far+.1)**2;w/=w.sum(1,keepdims=True)
out[others]=(d[i]*w[...,None]).sum(1)
# finger joints go with the fingers
A=f['A0'];Pp=f['P0']*10;Hh=m['heads'];Tt=m['tails']
for b,n in enumerate(names):
    if n.startswith('finger') or n.startswith('metacarpal'):
        for e,p,q in (('head',Hh[b],Pp[b]),('tail',Tt[b],Pp[b]+A[b]@(Tt[b]-Hh[b]))):
            a=np.array(rig['joints'][f'{n}____{e}']);a=a[~np.isin(a,ids)];out[a]=q-p
print('joint moves',[ (n,np.round(Pp[b]-Hh[b],2).tolist()) for b,n in enumerate(names) if n.startswith(('finger','wrist'))][:8])
np.savez_compressed(P+'sculpt.npz',move=out.astype('f2'))
import os;print(os.path.getsize(P+'sculpt.npz'),np.abs(out).max())
