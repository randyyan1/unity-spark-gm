# The sculpt's muscles, veins, creases and nails as slopes on the skin sheet (R,G) and how deep a spot lies (B).
import numpy as np,trimesh,sys
from scipy import ndimage
from scipy.spatial import cKDTree
from PIL import Image
u=np.load('out/uv.npz');r=np.load('out/rest.npz');X=np.load('out/fit.npz')['x'].astype(float);X=X+(np.load('out/fit.npz')['P'][0]-np.load('out/mh.npz',allow_pickle=True)['heads'][0]*.1);ids=r['ids'];inv=np.zeros(20000,int);inv[ids]=np.arange(len(ids))
FV=inv[u['fv']];FU=u['fuv'];UV=u['uv'].astype(float)
hi=np.load('out/GEO-body_male_realistic_hi.npz');sv=hi['v'].astype(float);sv[:,0]-=(sv[:,0].min()+sv[:,0].max())/2
sm=trimesh.Trimesh(sv,hi['t'],process=False);sn=np.array(sm.vertex_normals)
tri=np.concatenate([FV[:,[0,1,2]],FV[:,[0,2,3]]]);tu=np.concatenate([FU[:,[0,1,2]],FU[:,[0,2,3]]])
vn=np.array(trimesh.Trimesh(X,tri,process=False).vertex_normals)
# how hollow the sculpt is at three sizes
import scipy.sparse as sp
def hollow():
    # signed distance of each point to a smoothed copy
    e=sm.edges_unique;n=len(sv);A=sp.coo_matrix((np.ones(len(e)*2),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(n,n)).tocsr();A=sp.diags(1/np.maximum(np.asarray(A.sum(1)).ravel(),1))@A
    p=sv;out=0;last=0
    for i in range(1,161):
        p=p+(A@p-p)*.9
        if i in (10,40,160): out=out+((sv-p)*sn).sum(1)
    return out
hol=hollow()
def bake(uvpx,W,H,faces):
    tan=np.full((H,W,3),np.nan)
    P_=[];N_=[];TT=[];BB=[];IJ=[]
    for f in faces:
        a=tri[f];q=uvpx[tu[f]]
        lo=np.maximum(np.floor(q.min(0)-1).astype(int),0);hi_=np.minimum(np.ceil(q.max(0)+1).astype(int),[W,H])
        gx,gy=np.meshgrid(np.arange(lo[0],hi_[0])+.5,np.arange(lo[1],hi_[1])+.5)
        d=(q[1,0]-q[0,0])*(q[2,1]-q[0,1])-(q[2,0]-q[0,0])*(q[1,1]-q[0,1])
        if abs(d)<1e-9 or not gx.size: continue
        s=((gx-q[0,0])*(q[2,1]-q[0,1])-(q[2,0]-q[0,0])*(gy-q[0,1]))/d;t=((q[1,0]-q[0,0])*(gy-q[0,1])-(gx-q[0,0])*(q[1,1]-q[0,1]))/d
        ok=(s>-.02)&(t>-.02)&(s+t<1.02)
        if not ok.any(): continue
        s,t=s[ok][:,None],t[ok][:,None];iy,ix_=np.nonzero(ok)
        P_.append(X[a[0]]*(1-s-t)+X[a[1]]*s+X[a[2]]*t);n=vn[a[0]]*(1-s-t)+vn[a[1]]*s+vn[a[2]]*t;N_.append(n/np.linalg.norm(n,axis=1,keepdims=True))
        # the shader's frame: perturbNormal2Arb, v up
        e1,e2=X[a[1]]-X[a[0]],X[a[2]]-X[a[0]];U1=(uvpx[tu[f][1]]-uvpx[tu[f][0]])*[1,-1];U2=(uvpx[tu[f][2]]-uvpx[tu[f][0]])*[1,-1]
        TT.append(np.repeat([[e1,e2,U1,U2]],len(s),0) if 0 else (e1,e2,U1,U2,len(s)))
        IJ.append(np.stack([iy+lo[1],ix_+lo[0]],1))
    P0=np.concatenate(P_);N0=np.concatenate(N_);IJ=np.concatenate(IJ)
    rep=lambda k:np.concatenate([np.repeat(np.array(x[k])[None],x[4],0) for x in TT])
    e1,e2,U1,U2=(rep(k) for k in range(4))
    # gradient frame: the surface gradient of anything painted on the sheet is (dh/du)*gu+(dh/dv)*gv
    c1,c2=np.cross(e2,N0),np.cross(N0,e1)
    T=c1*U1[:,:1]+c2*U2[:,:1];B=c1*U1[:,1:]+c2*U2[:,1:]
    det=np.maximum((T*T).sum(1),(B*B).sum(1));k=1/np.sqrt(det)[:,None];T,B=T*k,B*k
    best=np.full(len(P0),9.);nn=N0.copy();h=np.zeros(len(P0));hl=np.zeros(len(P0))
    for sgn in (1,-1):
        loc,ri,ti=sm.ray.intersects_location(P0+(N0*.004*(1 if sgn>0 else -1)*-0)+N0*0,N0*-sgn,multiple_hits=False) if 0 else sm.ray.intersects_location(P0+N0*sgn*1e-5,N0*sgn,multiple_hits=False)
        dist=np.linalg.norm(loc-P0[ri],axis=1);bc=trimesh.triangles.points_to_barycentric(sm.triangles[ti],loc);n=(sn[sm.faces[ti]]*bc[...,None]).sum(1);n/=np.linalg.norm(n,axis=1,keepdims=True)
        ok=(dist<best[ri])&(dist<.009)&((n*N0[ri]).sum(1)>.25);i=ri[ok];best[i]=dist[ok];nn[i]=n[ok];h[i]=dist[ok]*sgn;hl[i]=(hol[sm.faces[ti]]*bc).sum(1)[ok]
    miss=best>8;print('missed',miss.mean(),'mean mm',best[~miss].mean()*1000)
    M=np.stack([T,B,N0],2);z=np.linalg.solve(M,nn[...,None])[...,0];s=np.clip(z[:,:2]/np.maximum(z[:,2:],.2),-2,2)
    img=np.zeros((H,W,4));img[IJ[:,0],IJ[:,1],:2]=s;img[IJ[:,0],IJ[:,1],2]=hl;img[IJ[:,0],IJ[:,1],3]=1-miss
    far,(ny,nx)=ndimage.distance_transform_edt(img[...,3]<.5,return_indices=True);cov=np.zeros((H,W),bool);cov[IJ[:,0],IJ[:,1]]=1
    img=np.where((far<10)[...,None],img[ny,nx],0);return img,cov
S_=2048;px=UV*[S_,-S_]+[0,S_]
cen=px[tu].mean(1)
hw=np.load('out/mh.npz',allow_pickle=True);hn=[i for i,x in enumerate(hw['names']) if str(x) in ('head','neck03')];hv=hw['w'][ids][:,hn].sum(1);head=(hv[tri].mean(1)>.5)|((cen[:,0]>1296)&(cen[:,1]>560)&(cen[:,1]<1720)&(hv[tri].mean(1)>0))
hn2=[i for i,x in enumerate(hw['names']) if str(x).startswith(('finger','metacarpal','wrist'))];hv2=hw['w'][ids][:,hn2].sum(1);hand=(hv2[tri].max(1)>.05)&(cen[:,0]>1150)&(cen[:,0]<1580)&(cen[:,1]>1610)&(cen[:,1]>1636+(243-.2*(cen[:,0]-1160)*1.8)/1.8*(cen[:,0]<1300))
faces=np.nonzero(~head)[0];a,ca=bake(px,S_,S_,faces)
Z=1.68;hx=(px-[1160,1636])*Z;b,cb=bake(hx,int(414*Z),int(396*Z),np.nonzero(hand)[0])
np.savez('out/bake.npz',body=a.astype('f4'),hand=b.astype('f4'),cb=ca,ch=cb)
v=lambda x:Image.fromarray(np.uint8(np.clip(np.stack([x[...,0]*.5+.5,x[...,1]*.5+.5,x[...,2]*200+.5],2),0,1)*255))
v(a).resize((1400,1400)).save('out/bake_body.png');v(b).save('out/bake_hand.png')
