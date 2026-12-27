# Poses our own left forearm and hand like the scanned one, lets the skin settle on it, and takes the pose out again.
import numpy as np,torch,trimesh,time
from scipy.spatial import cKDTree
from fingers import graph,line
torch.manual_seed(0);torch.set_num_threads(4)
t=lambda a:torch.tensor(np.asarray(a),dtype=torch.float32)
m=np.load('out/mh.npz',allow_pickle=True);V_=m['v']*.1;F=m['f'];W_=m['w'];H_=m['heads']*.1;T_=m['tails']*.1;names=[str(x) for x in m['names']];par_=m['par']
bs=[i for i,n in enumerate(names) if n.endswith('.L') and n.startswith(('lowerarm','wrist','metacarpal','finger'))];ix={names[b]:k for k,b in enumerate(bs)};B=len(bs)
par=[bs.index(par_[b]) if par_[b] in bs else -1 for b in bs];H,T=H_[bs],T_[bs];nm=[names[b] for b in bs]
w=W_[:,bs];own=w.sum(1);ids=np.where((own>.6)&np.isin(np.arange(len(V_)),np.unique(F)))[0]
V=V_[ids];W=w[ids]/own[ids][:,None];inv=np.full(len(V_),-1);inv[ids]=np.arange(len(ids));Q=inv[F];Q=Q[(Q>=0).all(1)]
print('points',len(V),nm)
d=np.load('l4.npz');a3=np.load('out/arm.npz');v3=np.load('l3.npz')['v'];arm3=np.where(a3['arm'])[0]
near,_=cKDTree(v3[arm3]).query(d['v'],distance_upper_bound=.004);q4=d['f'][(near<.004)[d['f']].all(1)]
u,q=np.unique(q4,return_inverse=True);sv=d['v'][u];sq=q.reshape(-1,4);st=np.concatenate([sq[:,[0,1,2]],sq[:,[0,2,3]]])
full=np.array(trimesh.Trimesh(d['v'],np.concatenate([d['f'][:,[0,1,2]],d['f'][:,[0,2,3]]]),process=False).vertex_normals);sn=full[u]
TIP=v3[[2238,29744,117853,1831,118159]]
rot=torch.zeros(B,3,requires_grad=True);sc=torch.zeros(B,requires_grad=True);lon=torch.zeros(B,requires_grad=True);size=torch.zeros(1,requires_grad=True)
tV,tW,tH=t(V),t(W),t(H)
tipv=[]
for k in range(1,6):
    b=ix[f'finger{k}-3.L'];c=np.where(W[:,b]>.5)[0];tipv.append(int(c[np.argmax((V[c]-H[b])@(T[b]-H[b]))]))
# start: tips and the middle of the forearm on each other
top=sv[sv[:,1]>1.235].mean(0);A=np.vstack([V[tipv],H[ix['lowerarm02.L']][None]*.6+H[ix['lowerarm01.L']][None]*.4]);C=np.vstack([TIP,top[None]])
a0,c0=A.mean(0),C.mean(0);U,s_,Vt=np.linalg.svd((A-a0).T@(C-c0));R0=Vt.T@np.diag([1,1,np.sign(np.linalg.det(Vt.T@U.T))])@U.T;s0=s_.sum()/((A-a0)**2).sum()
print('start size',s0,'err mm',np.linalg.norm((A-a0)@R0.T*s0+c0-C,axis=1)*1000)
r=H[0];base=torch.tensor(R0,dtype=torch.float32);place=t((r-a0)@R0.T*s0+c0);move=torch.zeros(3,requires_grad=True);S0=float(s0)
HAND=t([0. if n.startswith('lowerarm') else 1. for n in nm])
def rod(r):
    a=(r*r).sum(-1,keepdim=True).add(1e-12).sqrt();k=r/a;K=torch.zeros(len(r),3,3)
    K[:,0,1]=-k[:,2];K[:,0,2]=k[:,1];K[:,1,0]=k[:,2];K[:,1,2]=-k[:,0];K[:,2,0]=-k[:,1];K[:,2,1]=k[:,0]
    a=a[...,None];return torch.eye(3)+torch.sin(a)*K+(1-torch.cos(a))*(K@K)
axis=torch.nn.functional.normalize(t(T-H),dim=1);AA=axis[:,:,None]*axis[:,None,:]
def bones(rest=False):
    R=rod(torch.zeros(B,3) if rest else rot);g=1. if rest else torch.exp(size)*S0;th=torch.exp(sc)*g;ln=torch.exp(lon*HAND if rest else lon)*g;A=[];P=[];Q=[]
    for b in range(B):
        p=par[b];S=th[b]*(torch.eye(3)-AA[b])+ln[b]*AA[b]
        if p<0: Q.append(R[b] if rest else base@R[b]);P.append(tH[b] if rest else place+move)
        else: Q.append(Q[p]@R[b]);P.append(P[p]+A[p]@(tH[b]-tH[p]))
        A.append(Q[b]@S)
    return torch.stack(A),torch.stack(P)
def pose(v,rest=False):
    A,P=bones(rest);return (tW[...,None]*(torch.einsum('bij,vbj->vbi',A,v[:,None]-tH[None])+P[None])).sum(1)
qf=torch.tensor(Q)
def normals(v):
    n=torch.cross(v[qf[:,2]]-v[qf[:,0]],v[qf[:,3]]-v[qf[:,1]],dim=1);o=torch.zeros_like(v)
    for k in range(4): o=o.index_add(0,qf[:,k],n)
    return torch.nn.functional.normalize(o,dim=1)
print('normals out',float((normals(tV)*t(V-V.mean(0))).sum(1).mean()))
tree=cKDTree(np.hstack([sv,sn*.03]));gs,gm=graph(sv,sq),graph(V,Q);tsv=cKDTree(sv);mids=[]
for k in range(5):
    a=line(sv,gs,tsv.query(TIP[k])[1],.0008);b=line(V,gm,tipv[k],.004);print('finger',k+1,'web',a[0][a[4]],b[0][b[4]])
    for f in (.12,.3,.5,.7,.92):
        i=int(np.argmin(abs(a[0]-f*a[0][a[4]])));j=int(np.argmin(abs(b[0]-f*b[0][b[4]])));mids.append((b[3][j],a[1][i]))
reg=t([.3 if 'finger' in n else 2. if n.startswith('metacarpal') else .2 for n in nm]);screg=t([.3 if 'finger' in n else 1. for n in nm])
opt=torch.optim.Adam([{'params':[rot],'lr':.02},{'params':[sc,lon],'lr':.005},{'params':[move,size],'lr':.005}])
def corr(x): return tree.query(np.hstack([x,NN*.03]))
edge=np.zeros(len(sv),bool)
for it in range(700):
    x=pose(tV)
    if it%5==0:
        NN=normals(x).detach().numpy();cd,ci=corr(x.detach().numpy());good=t((cd<(.06 if it<300 else .025)).astype(float));q=t(sv[ci]);qn=t(sn[ci])
    pl=((x-q)*qn).sum(1);on=0 if it<120 else 1
    loss=on*(((pl**2)*good).mean()*6e4+(((x-q)**2).sum(1)*good).mean()*2e4)
    tips=sum(((x[tipv[k]]-t(TIP[k]))**2).sum() for k in range(5));ln_=sum(((x[i].mean(0)-t(p))**2).sum() for i,p in mids)
    loss=loss+tips*600+ln_*2000+((rot**2).sum(1)*reg).sum()*.05+(sc**2*screg).sum()*.3+(lon**2*screg).sum()*.2
    opt.zero_grad();loss.backward();opt.step()
    if it==450:
        for g in opt.param_groups: g['lr']*=.3
    if it%100==0 or it==699: print(it,round(loss.item(),3),float((pl.abs()*good).sum()/good.sum())*1000,'mm tips',float(tips)**.5*1000,flush=True)
half=torch.zeros(len(V),3,requires_grad=True)
E_=np.unique(np.sort(np.concatenate([Q[:,[k,(k+1)%4]] for k in range(4)]),1),axis=0);E_=torch.tensor(E_);deg=torch.zeros(len(V)).index_add(0,E_.ravel(),torch.ones(E_.numel()))
lap=lambda d:torch.zeros_like(d).index_add(0,E_[:,0],d[E_[:,1]]).index_add(0,E_[:,1],d[E_[:,0]])/deg[:,None].clamp(min=1)-d
opt=torch.optim.Adam([{'params':[half],'lr':.0008},{'params':[rot],'lr':.002},{'params':[sc,lon,size,move],'lr':.0005}]);N=700
for it in range(N):
    x=pose(tV+half)
    if it%6==0:
        NN=normals(x).detach().numpy();cd,ci=corr(x.detach().numpy());q=t(sv[ci]);qn=t(sn[ci]);dn=(NN*sn[ci]).sum(1);good=t((np.linalg.norm(sv[ci]-x.detach().numpy(),axis=1)<(.02 if it<200 else .008))*(dn>.5)*1.)
    a=np.interp(it,[0,150,400,N],[40,10,2,.8]);pl=((x-q)*qn).sum(1)
    ln_=sum(((x[i].mean(0)-t(p))**2).sum() for i,p in mids)
    loss=((pl**2)*good).mean()*6e5+(((x-q)**2).sum(1)*good).mean()*4e4+(lap(half)**2).sum(1).mean()*1e6*a+(half**2).sum(1).mean()*20*a+ln_*np.interp(it,[0,300],[500,0])+((rot**2).sum(1)*reg).sum()*.01
    opt.zero_grad();loss.backward();opt.step()
    if it==500:
        for g in opt.param_groups: g['lr']*=.3
    if it%100==0 or it==N-1: print('B',it,round(loss.item(),3),(pl.abs()*good).sum().item()/good.sum().item()*1000,'mm; matched',good.mean().item(),flush=True)
with torch.no_grad(): x=pose(tV+half).numpy();rest=pose(tV+half,True).numpy();A0,P0=bones(True)
print('scale',float(torch.exp(size)*S0),{n:(round(float(torch.exp(sc[i])),2),round(float(torch.exp(lon[i])),2)) for i,n in enumerate(nm)})
np.savez('out/fit.npz',x=x,rest=rest,V=V,Q=Q,ids=ids,good=good.numpy(),A0=A0.numpy(),P0=P0.numpy(),nm=nm,H=H,T=T)
from ray import shade
from PIL import Image
tr=np.concatenate([Q[:,[0,1,2]],Q[:,[0,2,3]]]);o=Image.new('RGB',(2000,2100))
for k,y in enumerate((0,1.57,3.14,4.7)):
    o.paste(shade(sv,st,sv.mean(0)+[0,-.06,.05],.28,y,500,700),(k*500,0));o.paste(shade(x,tr,sv.mean(0)+[0,-.06,.05],.28,y,500,700),(k*500,700))
    c=rest[W[:,[i for i,n in enumerate(nm) if 'finger' in n]].sum(1)>.5].mean(0);o.paste(shade(rest,tr,c,.3,y,250,700),(k*500,1400));o.paste(shade(V,tr,c,.3,y,250,700),(k*500+250,1400))
o.save('fit.png')
