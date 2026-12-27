# The scan's skin (colour) and fine shape (slopes, hollows) on our skin sheet: the big hand page, and hand and forearm in place on the body.
import numpy as np,trimesh,sys
from scipy import ndimage
from scipy.spatial import cKDTree
import scipy.sparse as sp
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
z=np.load('out/fit.npz',allow_pickle=True);x,Q,ids=z['x'].astype(float),z['Q'],z['ids']
u=np.load('out/uv.npz');FV,FU,UV=u['fv'],u['fuv'],u['uv'].astype(float)
inv=np.full(20000,-1);inv[ids]=np.arange(len(ids));k=(inv[FV]>=0).all(1);fq=inv[FV[k]];fu=FU[k]
tri=np.concatenate([fq[:,[0,1,2]],fq[:,[0,2,3]]]);tu=np.concatenate([fu[:,[0,1,2]],fu[:,[0,2,3]]])
vn=np.array(trimesh.Trimesh(x,tri,process=False).vertex_normals)
d=np.load('l5.npz');lo=x.min(0)-.02;hi=x.max(0)+.02
inb=((d['v']>lo)&(d['v']<hi)).all(1);fk=inb[d['f']].all(1);f=d['f'][fk];ft=d['ft'][fk]
uu,q=np.unique(f,return_inverse=True);v=d['v'][uu];q=q.reshape(-1,4);t=d['t']
T=np.concatenate([q[:,[0,1,2]],q[:,[0,2,3]]]);TT=np.concatenate([ft[:,[0,1,2]],ft[:,[0,2,3]]])
m=trimesh.Trimesh(v,T,process=False);n=np.array(m.vertex_normals);print('scan piece',len(v))
e=m.edges_unique;A=sp.coo_matrix((np.ones(len(e)*2),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(len(v),)*2).tocsr();A=sp.diags(1/np.maximum(np.asarray(A.sum(1)).ravel(),1))@A
p=v;hol=0
for i in range(1,161):
    p=p+(A@p-p)*.9
    if i in (10,40,160): hol=hol+((v-p)*n).sum(1)
tex=np.asarray(Image.open(sys.argv[1]).convert('RGB'));N_=tex.shape[0]
lin=((np.arange(256)/255.)**2.2)
def bake(px,W,H,faces):
    P_,Nn,IJ,Fr=[],[],[],[]
    for g in faces:
        a=tri[g];c=px[tu[g]];l=np.maximum(np.floor(c.min(0)-1).astype(int),0);h=np.minimum(np.ceil(c.max(0)+1).astype(int),[W,H])
        gx,gy=np.meshgrid(np.arange(l[0],h[0])+.5,np.arange(l[1],h[1])+.5);D=(c[1,0]-c[0,0])*(c[2,1]-c[0,1])-(c[2,0]-c[0,0])*(c[1,1]-c[0,1])
        if abs(D)<1e-9 or not gx.size: continue
        s=((gx-c[0,0])*(c[2,1]-c[0,1])-(c[2,0]-c[0,0])*(gy-c[0,1]))/D;r=((c[1,0]-c[0,0])*(gy-c[0,1])-(gx-c[0,0])*(c[1,1]-c[0,1]))/D
        ok=(s>-.02)&(r>-.02)&(s+r<1.02)
        if not ok.any(): continue
        iy,ii=np.nonzero(ok);s,r=s[ok][:,None],r[ok][:,None];P_.append(x[a[0]]*(1-s-r)+x[a[1]]*s+x[a[2]]*r);k=vn[a[0]]*(1-s-r)+vn[a[1]]*s+vn[a[2]]*r;Nn.append(k/np.linalg.norm(k,axis=1,keepdims=True))
        Fr.append((x[a[1]]-x[a[0]],x[a[2]]-x[a[0]],(c[1]-c[0])*[1,-1],(c[2]-c[0])*[1,-1],len(s)));IJ.append(np.stack([iy+l[1],ii+l[0]],1))
    P0,N0,IJ=np.concatenate(P_),np.concatenate(Nn),np.concatenate(IJ);rep=lambda j:np.concatenate([np.repeat(np.array(y[j])[None],y[4],0) for y in Fr])
    e1,e2,U1,U2=(rep(j) for j in range(4));c1,c2=np.cross(e2,N0),np.cross(N0,e1);Tn=c1*U1[:,:1]+c2*U2[:,:1];B=c1*U1[:,1:]+c2*U2[:,1:]
    j=1/np.sqrt(np.maximum((Tn*Tn).sum(1),(B*B).sum(1)))[:,None];Tn,B=Tn*j,B*j
    best=np.full(len(P0),9.);nn=N0.copy();hl=np.zeros(len(P0));col=np.zeros((len(P0),3))
    for sg in (1,-1):
        loc,ri,ti=m.ray.intersects_location(P0+N0*sg*1e-5,N0*sg,multiple_hits=False);ds=np.linalg.norm(loc-P0[ri],axis=1);bc=trimesh.triangles.points_to_barycentric(m.triangles[ti],loc)
        k=(n[T[ti]]*bc[...,None]).sum(1);k/=np.linalg.norm(k,axis=1,keepdims=True);ok=(ds<best[ri])&(ds<.006)&((k*N0[ri]).sum(1)>.2);i=ri[ok];best[i]=ds[ok];nn[i]=k[ok];hl[i]=(hol[T[ti]]*bc).sum(1)[ok]
        w=(t[TT[ti]]*bc[...,None]).sum(1)[ok];X,Y=w[:,0]*N_-.5,(1-w[:,1])*N_-.5
        s=0
        for ox in (-1.2,0,1.2):
            for oy in (-1.2,0,1.2): s=s+lin[tex[np.clip(np.round(Y+oy).astype(int),0,N_-1),np.clip(np.round(X+ox).astype(int),0,N_-1)]]
        col[i]=s/9
    miss=best>8;print('missed',miss.mean(),'mm',best[~miss].mean()*1000)
    z=np.linalg.solve(np.stack([Tn,B,N0],2),nn[...,None])[...,0];s=np.clip(z[:,:2]/np.maximum(z[:,2:],.2),-2,2)
    im=np.zeros((H,W,7));im[IJ[:,0],IJ[:,1]]=np.concatenate([s,hl[:,None],col,1-miss[:,None].astype(float)],1)
    far,(a,b)=ndimage.distance_transform_edt(im[...,6]<.5,return_indices=True);cov=np.zeros((H,W),bool);cov[IJ[:,0],IJ[:,1]]=1
    return np.where((far<14)[...,None],im[a,b],0),cov
px=UV*[2048,-2048]+[0,2048];cen=px[tu].mean(1)
hv=np.zeros(len(x));mh=np.load('out/mh.npz',allow_pickle=True);hn=[i for i,y in enumerate(mh['names']) if str(y).startswith(('finger','metacarpal','wrist'))];hv=mh['w'][ids][:,hn].sum(1)
hand=(hv[tri].max(1)>.05)&(cen[:,0]>1150)&(cen[:,0]<1580)&(cen[:,1]>1610);ZZ=3.36
b,cb=bake((px-[1160,1636])*ZZ,int(414*ZZ),int(396*ZZ),np.nonzero(hand)[0]);arm=np.nonzero(~hand)[0]
print('forearm on the sheet',px[tu[arm]].reshape(-1,2).min(0),px[tu[arm]].reshape(-1,2).max(0))
a,ca=bake(px,2048,2048,arm)
np.savez('out/bake.npz',hand=b.astype('f4'),ch=cb,body=a.astype('f4'),cb=ca)
s=lambda c:np.uint8(np.clip(c*1.6,0,1)**(1/2.2)*255);v3=lambda q:np.uint8(np.clip(np.stack([q[...,0]*.5+.5,q[...,1]*.5+.5,q[...,2]*200+.5],2),0,1)*255)
Image.fromarray(np.concatenate([s(b[...,3:6]),v3(b)],1)).resize((2000,957)).save('bake.png');Image.fromarray(np.concatenate([s(a[...,3:6]),v3(a)],1)).resize((2000,1000)).save('bakeb.png')
