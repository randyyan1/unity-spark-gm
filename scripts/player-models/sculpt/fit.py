# Poses MakeHuman's body like the sculpt, then lets its skin settle on the sculpt's.
import numpy as np,torch,trimesh,sys,time
from scipy.spatial import cKDTree
sys.path.insert(0,'code')
from fingers import *
torch.manual_seed(0);torch.set_num_threads(4)
m=np.load('out/mh.npz',allow_pickle=True);V=m['v']*.1;F=m['f'];W=m['w'];par=m['par'];H=m['heads']*.1;T=m['tails']*.1;names=[str(x) for x in m['names']];ix={n:i for i,n in enumerate(names)}
ids=np.unique(F);inv=np.zeros(len(V),int);inv[ids]=np.arange(len(ids));F=inv[F];V=V[ids];W=W[ids]
hi=np.load('out/GEO-body_male_realistic_hi.npz');lo=np.load('out/GEO-body_male_realistic_lo.npz')
sv=hi['v'].astype(float);st=hi['t'];cx=(sv[:,0].min()+sv[:,0].max())/2;sv[:,0]-=cx
sm=trimesh.Trimesh(sv,st,process=False);sn=np.array(sm.vertex_normals)
lv=lo['v'].astype(float);lv[:,0]-=cx
tipid={'L':[9922,9865,9650,9638,9627],'R':[4626,4562,4354,4342,4331]}
# only the visible skin of the sculpt; eyes, mouth bag are left out by normals and distance
B=len(names);t=lambda a:torch.tensor(np.asarray(a),dtype=torch.float32)
tV,tW,tH=t(V),t(W),t(H)
rot=torch.zeros(B,3,requires_grad=True);sc=torch.zeros(B,requires_grad=True);move=torch.zeros(3,requires_grad=True)
with torch.no_grad():
    move[1]=float(sv[:,1].max()-V[:,1].max())
def rod(r):
    a=(r*r).sum(-1,keepdim=True).add(1e-12).sqrt();k=r/a;K=torch.zeros(len(r),3,3)
    K[:,0,1]=-k[:,2];K[:,0,2]=k[:,1];K[:,1,0]=k[:,2];K[:,1,2]=-k[:,0];K[:,2,0]=-k[:,1];K[:,2,1]=k[:,0]
    a=a[...,None];return torch.eye(3)+torch.sin(a)*K+(1-torch.cos(a))*(K@K)
axis=torch.nn.functional.normalize(t(T-H),dim=1);AA=axis[:,:,None]*axis[:,None,:]
size=torch.zeros(1,requires_grad=True);lon=torch.zeros(B,requires_grad=True)
def bones(rot_=None,lon_=None):
    R=rod(rot if rot_ is None else rot_);g=torch.exp(size);th=torch.exp(sc)*g;ln=torch.exp(lon if lon_ is None else lon_)*g;A=[];P=[];Q=[]
    for b in range(B):
        p=par[b];S=th[b]*(torch.eye(3)-AA[b])+ln[b]*AA[b]
        if p<0: Q.append(R[b]);P.append(tH[b]+move)
        else: Q.append(Q[p]@R[b]);P.append(P[p]+A[p]@(tH[b]-tH[p]))
        A.append(Q[b]@S)
    return torch.stack(A),torch.stack(P)
def pose(v):
    A,P=bones();x=torch.einsum('bij,vbj->vbi',A,v[:,None]-tH[None])+P[None]
    return (tW[...,None]*x).sum(1)
def normals(v):
    f=torch.tensor(F);n=torch.cross(v[f[:,2]]-v[f[:,0]],v[f[:,3]]-v[f[:,1]],dim=1)
    o=torch.zeros_like(v);
    for k in range(4): o=o.index_add(0,f[:,k],n)
    return torch.nn.functional.normalize(o,dim=1)
head=V[:,1]>H[ix['head']][1]+.02
tree=cKDTree(np.hstack([sv,sn*.03]))
tipv={}
for s in 'LR':
    for k in range(1,6):
        b=ix[f'finger{k}-3.{s}'];c=np.where(W[:,b]>.5)[0];d=(V[c]-H[b])@(T[b]-H[b]);tipv[s,k]=c[np.argmax(d)]
gs,gm=graph(sv,st),graph(V,F);tsv=cKDTree(sv);mids=[]
for s in 'LR':
    for k in range(1,6):
        a=line(sv,gs,tsv.query(lv[tipid[s][k-1]])[1],.0008);b=line(V,gm,tipv[s,k],.004)
        for f in (.12,.3,.5,.7,.92):
            i=int(np.argmin(abs(a[0]-f*a[0][a[4]])));j=int(np.argmin(abs(b[0]-f*b[0][b[4]])))
            mids.append((b[3][j],a[1][i]))
top=int(V[:,1].argmax());feet=[]
for g in (1,-1):
    a=np.where((V[:,0]*g>0)&(V[:,1]<V[:,1].min()+.09))[0];b=np.where((sv[:,0]*g>0)&(sv[:,1]<sv[:,1].min()+.09))[0]
    way=np.array([0,0,1.]) 
    for A,Bv in ((V[a],sv[b]),):
        # the foot's own long axis: from the heel to the toes
        def ends(p):
            q=p-p.mean(0);u=np.linalg.svd(q[:,[0,2]][:4000],full_matrices=False)[2][0];u=u*np.sign(u[1]);k=q[:,[0,2]]@u;return k.argmin(),k.argmax()
        i,j=ends(A);k,l=ends(Bv);feet+=[(int(a[i]),int(b[k])),(int(a[j]),int(b[l]))]
print([(V[a].round(2),sv[b].round(2)) for a,b in feet])
free=[i for i,n in enumerate(names)]
reg=t([ .3 if 'finger' in n else 30. if n.startswith(('neck','head')) else 2. if n.startswith(('spine','pelvis','root','metacarpal','clavicle','shoulder')) else .15 for n in names])
screg=t([.3 if 'finger' in n else 2 for n in names])
opt=torch.optim.Adam([{'params':[rot],'lr':.02},{'params':[sc],'lr':.005},{'params':[move,size],'lr':.01},{'params':[lon],'lr':.005}])
# finger and foot landmarks first
def corr(x,n,k=1):
    d,i=tree.query(np.hstack([x,n*.03]));return i,d
ta=time.time()
for it in range(700):
    x=pose(tV);loss=0
    far=np.ones(len(V))
    if it%5==0 or it<1:
        xn=x.detach().numpy();nn=normals(x).detach().numpy();ci,cd=corr(xn,nn);good=t((cd<(.12 if it<300 else .05)).astype(float)*np.where(head,.15,1))
        q=t(sv[ci]);qn=t(sn[ci])
    w=0 if it<120 else 1
    pl=((x-q)*qn).sum(1);loss=loss+w*((pl**2)*good).mean()*1e4*3+w*(((x-q)**2).sum(1)*good).mean()*1e4
    tips=sum(((x[tipv[s,k]]-t(lv[tipid[s][k-1]]))**2).sum() for s in 'LR' for k in range(1,6))
    line_=sum(((x[i].mean(0)-t(p))**2).sum() for i,p in mids)
    loss=loss+tips*300+line_*(2000 if it<400 else 1000)
    if it<250:
        loss=loss+300*(x[top,1]-float(sv[:,1].max()))**2+sum(300*((x[a]-t(sv[b]))**2).sum() for a,b in feet)
    loss=loss+((rot**2).sum(1)*reg).sum()*.5+(sc**2*screg).sum()+(lon**2*screg).sum()*.5
    opt.zero_grad();loss.backward();opt.step()
    if it==450:
        for g in opt.param_groups: g['lr']*=.3
    if it%100==0 or it==699: print(it,loss.item(),float((pl.abs()*good).sum()/good.sum())*1000,'mm tips',tips.item(),line_.item(),round(time.time()-ta),flush=True)

mir=cKDTree(V).query(V*[-1,1,1])[1];print('mirror',np.abs(V[mir]*[-1,1,1]-V).max())
half=torch.zeros(len(V),3,requires_grad=True);tm=torch.tensor(mir);flip=t([-1,1,1])
def off(): return (half+half[tm]*flip)/2
E_=np.unique(np.sort(np.concatenate([F[:,[k,(k+1)%4]] for k in range(4)]),1),axis=0);E_=torch.tensor(E_);deg=torch.zeros(len(V)).index_add(0,E_.ravel(),torch.ones(E_.numel()))
def lap(d):
    o=torch.zeros_like(d).index_add(0,E_[:,0],d[E_[:,1]]).index_add(0,E_[:,1],d[E_[:,0]]);return o/deg[:,None]-d
opt2=torch.optim.Adam([{'params':[half],'lr':.0015},{'params':[rot],'lr':.002},{'params':[sc,lon],'lr':.0005},{'params':[size,move],'lr':.0005}])
N=600
for it in range(N):
    x=pose(tV+off())
    if it%6==0:
        nn=normals(x).detach().numpy();ci,cd=corr(x.detach().numpy(),nn);q=t(sv[ci]);qn=t(sn[ci]);dn=(normals(x).detach()*qn).sum(1).numpy()
        good=t((np.linalg.norm(sv[ci]-x.detach().numpy(),axis=1)<(.04 if it<200 else .02)).astype(float)*(dn>.5)*np.where(head,.02,1))
    a=np.interp(it,[0,150,400,N],[40,10,2.5,1.2])
    pl=((x-q)*qn).sum(1);d=off()
    line_=sum(((x[i].mean(0)-t(p))**2).sum() for i,p in mids)
    loss=((pl**2)*good).mean()*3e5+(((x-q)**2).sum(1)*good).mean()*2e4+(lap(d)**2).sum(1).mean()*1e6*a*.5+(d**2).sum(1).mean()*20*a+line_*np.interp(it,[0,300],[500,0])+((rot**2).sum(1)*reg).sum()*.1
    opt2.zero_grad();loss.backward();opt2.step()
    if it==450:
        for g in opt2.param_groups: g['lr']*=.3
    if it%100==0 or it==N-1: print('B',it,loss.item(),(pl.abs()*good).sum().item()/good.sum().item()*1000,'mm; matched',(good>0).float().mean().item(),round(time.time()-ta),flush=True)
D_=off().detach()
np.savez('out/fit.npz',d=D_.numpy())
tV0=tV
tV=tV+D_
np.savez('out/pose.npz',rot=rot.detach().numpy(),sc=sc.detach().numpy(),lon=lon.detach().numpy(),size=size.detach().numpy(),move=move.detach().numpy(),x=pose(tV).detach().numpy(),F=F,ids=ids)
sys.path.insert(0,'code')

A_,P_=bones();np.savez('out/fit.npz',d=D_.numpy(),x=pose(tV).detach().numpy(),A=A_.detach().numpy(),P=P_.detach().numpy())
# The same skin at rest on our own bones: their lengths stay ours, only the hands take the sculpt's.
hand=t([1. if ('finger' in n or 'metacarpal' in n or 'wrist' in n) else 0. for n in names])
with torch.no_grad():
    keep=size.clone();stay=move.clone();size.zero_();move.zero_()
    A0,P0=bones(torch.zeros(B,3),lon*hand)
    x0=torch.einsum('bij,vbj->vbi',A0,tV[:,None]-tH[None])+P0[None];rest=(tW[...,None]*x0).sum(1).numpy()
    size.copy_(keep);move.copy_(stay)
print('size',float(torch.exp(size)),{n:(round(float(torch.exp(sc[i])),2),round(float(torch.exp(lon[i])),2)) for i,n in enumerate(names) if n.endswith('.L') or '.' not in n})
np.savez('out/rest.npz',rest=rest,V=V,F=F,ids=ids);np.savez('out/fit.npz',d=D_.numpy(),x=pose(tV).detach().numpy(),A=A_.detach().numpy(),P=P_.detach().numpy(),A0=A0.numpy(),P0=P0.numpy(),sc=sc.detach().numpy(),lon=lon.detach().numpy())
from ray import shade
from PIL import Image
x=pose(tV).detach().numpy();tr=np.concatenate([F[:,[0,1,2]],F[:,[0,2,3]]])
o=Image.new('RGB',(2000,1500))
for r,(a,b) in enumerate(((x,tr),(sv,st))):
    o.paste(shade(a,b,[0,.85,.03],1.8,.3,600,750),(0,r*750));o.paste(shade(a,b,[.38,.8,.1],.3,.6,460,750),(600,r*750));o.paste(shade(a,b,[.38,.8,.1],.3,1.8,460,750),(1060,r*750));o.paste(shade(a,b,[.15,.15,.05],.4,.6,480,750),(1520,r*750))
o.save('out/pose.png')
o=Image.new('RGB',(2400,1200))
for r,a in enumerate((V,rest)):
    for k,y in enumerate((0,.7,1.57,3.14)): o.paste(shade(a,tr,[0,-.05,.03],1.95,y,400,600),(k*400,r*600))
    o.paste(shade(a,tr,[.69,.46,.38],.3,.9,400,600),(1600,r*600));o.paste(shade(a,tr,[.69,.46,.38],.3,2.4,400,600),(2000,r*600))
o.save('out/rest.png')
