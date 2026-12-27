# The scanned hand and forearm into sculpt.npz, sculpt_relief.png and hand_skin.png. Both hands are the left one, mirrored.
import sys,re,json,numpy as np
from PIL import Image
from scipy import ndimage as nd
P,D=sys.argv[2]+'/',sys.argv[1];O='out/'
src=open(P+'build_players.py').read().split('# ---- hands -')[0]
sys.argv=['x',D,O+'tmp'];sys.path.insert(0,P);__file__=P+'build_players.py'
src=src.replace("HERE / 'sculpt.npz'","'sculpt-old.npz'");exec(src)
OPEN=rest_of(*bodies())
z=np.load(O+'fit.npz',allow_pickle=True);ids,V=z['ids'],z['V']*10;d=z['rest']*10-V;assert abs(OPEN[ids]-V).max()<1e-3
nm=[str(x) for x in z['nm']];H,T,A,Pp=z['H']*10,z['T']*10,z['A0'],z['P0']*10
st=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1));el,wr=H[0],H[nm.index('wrist.L')]
LESS=.95  # his hand came out 23.6 cm on a man of two metres; players of that height have about 22.4
i_=nm.index('wrist.L');P1=Pp[i_].copy();past=lambda x:1+(LESS-1)*st(-.3,.3,(x-P1)@(wr-el)/((wr-el)@(wr-el))*4)[...,None]
d=P1+(V+d-P1)*past(V+d)-V;Pp=P1+(Pp-P1)*np.where(np.array([n.startswith(('lowerarm','wrist')) for n in nm]),1,LESS)[:,None];A=A*np.where(np.array([n.startswith('lowerarm') for n in nm]),1,LESS)[:,None,None]
u=(V-el)@(wr-el)/((wr-el)@(wr-el));st=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
d=d*st(.25,.62,u)[:,None]
# where the skin folded over itself, between the fingers and round the nails, the shape is calmed
Q=z['Q'];E=np.unique(np.sort(np.concatenate([Q[:,[k,(k+1)%4]] for k in range(4)]),1),axis=0);deg=np.bincount(E.ravel(),minlength=len(V))[:,None]
def around(a):
    o=np.zeros_like(a);np.add.at(o,E[:,0],a[E[:,1]]);np.add.at(o,E[:,1],a[E[:,0]]);return o/np.maximum(deg,1)
for _ in range(14):
    m=around(d);rough=np.linalg.norm(m-d,axis=1);d=d+(m-d)*st(.006,.02,np.maximum(rough,around(rough[:,None])[:,0]))[:,None]*.6
move=np.load('sculpt-old.npz')['move'].astype(float);print('hand moves up to',np.abs(d).max()*10,'cm')
mir=cKDTree(OPEN).query(OPEN*[-1,1,1])[1]
add=np.zeros((NV,3));add[ids]=d
skin_=np.unique(FV[in_group('body')]);other=np.setdiff1d(np.arange(NV),skin_)
far,i=cKDTree(OPEN[skin_]).query(OPEN[other],24);w=1/(far+.1)**2;w/=w.sum(1,keepdims=True)
jv=np.array(sorted({a for q in rig['joints'].values() for a in q}-set(skin_)))
m=np.isin(other,jv);add[other]=(add[skin_][i]*w[...,None]).sum(1)*(~m[:,None])
for b,n in enumerate(nm):
    if n.startswith(('finger','metacarpal')):
        for e,p,q in (('head',H[b],Pp[b]),('tail',T[b],Pp[b]+A[b]@(T[b]-H[b]))):
            a=np.array(rig['joints'][f'{n}____{e}']);a=a[~np.isin(a,skin_)];add[a]=q-p
left=OPEN[:,0]>0;add[~left]=0
# the right side: the same point of the left one, by MakeHuman's own symmetry (the sculpt moved some of the two sides apart)
flat=OPEN-SCULPT;twin=cKDTree(flat).query(flat*[-1,1,1])[1];moved=np.linalg.norm(add,axis=1)>0
R=~left&(np.linalg.norm(flat[twin]*[-1,1,1]-flat,axis=1)<.01);print('right side',R.sum(),'moved left',moved.sum(),'right',(np.linalg.norm(add[twin[R]],axis=1)>0).sum())
add[R]=add[twin[R]]*[-1,1,1]
# and it ends up as an exact mirror where the scan rules
full=OPEN+add;arm=R&moved[twin];k=np.minimum(1,np.linalg.norm(add[twin],axis=1)/.02)[:,None];add[arm]+=((full[twin]*[-1,1,1]-full)*k)[arm]
np.savez_compressed(P+'sculpt.npz',move=(move+add).astype('f2'))
# ---- pictures
b=np.load(O+'bake.npz');h,c=b['hand'],b['ch'];half=lambda a:(a[:a.shape[0]//2*2,:a.shape[1]//2*2].reshape(a.shape[0]//2,2,a.shape[1]//2,2,-1)).mean((1,3))
h=half(h.astype(float));c=half(c[...,None].astype(float))[...,0]>.5;Hh,Ww=h.shape[:2];print(h.shape)
col=h[...,3:6];ok=h[...,6]>.5;lum=col@[.3,.59,.11]
bad=(lum<.05)&ok;ok&=~bad;_,(y,x)=nd.distance_transform_edt(~ok,return_indices=True);col=col[y,x]
yy,xx=np.mgrid[:Hh,:Ww]
old=np.asarray(Image.open(D+'/skins/young_darkskinned_male/young_darkskinned_male_diffuse.png' if 0 else next(Path(D).rglob('young_darkskinned_male_diffuse.png'))).convert('RGB').resize((2048,2048))).astype(float)/255
palm=np.asarray(Image.fromarray(np.uint8(np.clip((old@[.3,.5,.2]-.36)/.2,0,1)*255)).crop((1160,1636,1574,2032)).resize((Ww,Hh),Image.BICUBIC)).astype(float)/255;palm=nd.gaussian_filter(palm,5)
nail=np.zeros((Hh,Ww));f=1391/1000/2
for cx,cy,rx,ry in ((106,710,23,25),(290,912,15,18),(564,912,18,19),(712,767,18,17),(743,586,16,10)): nail=np.maximum(nail,np.clip((1.05-np.hypot((xx/f-cx)/rx,(yy/f-cy)/ry))/.12,0,1))
back=ok&(palm<.1)&(nail<.1);mean=np.median(col[back&(yy<Hh*.62)],0);print('back of the hand',mean)
r=col/mean;L=r@[.3,.59,.11]
# his knuckles and fingertips are pink because he is pale: only a part of that shows on browner skin
light=L[...,None]*(1+(r/L[...,None]-1)*.55)
fine=L/nd.gaussian_filter(L,14)
dark=(nd.gaussian_filter(L,14)**.6*fine**1.35)[...,None]*(1+(r/L[...,None]-1)*.45)
dark=dark*(1+palm[...,None]*np.array([.62,.50,.42]))*(1+nail[...,None]*(1-palm[...,None])*np.array([.75,.62,.60]))
en=lambda a:np.uint8(np.round(np.clip(a/3,0,1)**(1/2.2)*255))
Image.fromarray(np.concatenate([en(light),en(dark)],1)).save(P+'hand_skin.png',optimize=True)
g=lambda a,s:nd.gaussian_filter(a,s);l=np.log(np.maximum(lum[y,x],.02));hh=np.clip(g(l,.7)-g(l,6),-.25,.12)*.0016*(1-nail*.8)
gy,gx=np.gradient(hh/(19/39/1.68*1e-3));s=h[...,:2]*1.1;s[~(h[...,6]>.5)]=0
s=np.where(np.linalg.norm(s,axis=2,keepdims=True)>1.3,np.stack([g(s[...,k],4) for k in(0,1)],2),s)+np.stack([gx,-gy],2)
q=np.linalg.norm(s,axis=2,keepdims=True);s=s/np.maximum(1,(q/.9)**1.6);n=np.concatenate([s,np.ones((Hh,Ww,1))],2);n/=np.linalg.norm(n,axis=2,keepdims=True)
hol=h[...,2];open_=np.clip(.75+np.where(hol>0,hol*.45,hol)*60,0,1)
new=np.uint8(np.round(np.clip(np.stack([n[...,0]*.5+.5,n[...,1]*.5+.5,open_],2),0,1)*255));rel=np.asarray(Image.open('relief-old.png').convert('RGB')).copy()
c_=nd.binary_dilation(c,iterations=8);rel[600:600+Hh,1351:1351+Ww]=np.where(c_[...,None],new,[128,128,191]);# ---- the forearm, from where his sleeve ends to the wrist
B,cb=b['body'].astype(float),b['cb'];X0_,X1_,Y0_,Y1_=1340,1545,255,485;box=np.s_[Y0_:Y1_,X0_:X1_];B=B[box];lb=B[...,3:6]@[.3,.59,.11]
okb=nd.binary_erosion(cb[box]&(lb>.12),iterations=2);_,(y,x)=nd.distance_transform_edt(~okb,return_indices=True);B=B[y,x];yy,xx=np.mgrid[Y0_:Y1_,X0_:X1_]
w=st(1368,1405,xx);ac=B[...,3:6]/np.median(B[...,3:6][okb],0);aL=(ac@[.3,.59,.11]);g=lambda a,s:nd.gaussian_filter(a,s)
wide=g(aL,14);aL=aL/wide**.85;tint=ac/(ac@[.3,.59,.11])[...,None];al=aL[...,None]*(1+(tint-1)*.55);ad=((g(aL,6)**.7*(aL/g(aL,6))**1.35)[...,None])*(1+(tint-1)*.4)
plain=st(1524,1537,xx)[...,None];al,ad=[a+(1-a)*plain for a in(al,ad)]
Image.fromarray(np.dstack([np.concatenate([en(al),en(ad)],1),np.uint8(np.tile(w*255,(1,2)))])).save(P+'arm_skin.png',optimize=True)
s=B[...,:2]*1.15;l=np.log(np.maximum(lb[y,x],.02));hh=np.clip(g(l,.6)-g(l,5),-.2,.1)*.0011;gy,gx=np.gradient(hh/.75e-3);s=(s+np.stack([gx,-gy],2))*(1-plain*.8)
q=np.linalg.norm(s,axis=2,keepdims=True);s=s/np.maximum(1,(q/.9)**1.6);n=np.concatenate([s,np.ones(s.shape[:2]+(1,))],2);n/=np.linalg.norm(n,axis=2,keepdims=True);ho=B[...,2]
ne=np.stack([n[...,0]*.5+.5,n[...,1]*.5+.5,np.clip(.75+np.where(ho>0,ho*.45,ho)*60,0,1)],2)*255
o=rel[box].astype(float);rel[box]=np.round(o+(ne-o)*w[...,None])
mx=np.s_[Y0_:Y1_,1574-X1_:1574-X0_];nm_=ne[:,::-1].copy();nm_[...,0]=255-nm_[...,0];o=rel[mx].astype(float);rel[mx]=np.round(o+(nm_-o)*w[:,::-1,None])
Image.fromarray(rel).save(P+'sculpt_relief.png',optimize=True)
