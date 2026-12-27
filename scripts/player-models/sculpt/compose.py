# bake.npz + the fine lines in MakeHuman's own skin picture -> sculpt_relief.png: normal x, normal y, and how open a spot is.
import numpy as np,sys
from PIL import Image
from scipy import ndimage as nd
from scipy.spatial import cKDTree
z=np.load('out/bake.npz');body,hand=z['body'],z['hand'];rng=np.random.default_rng(5)
tex=np.asarray(Image.open(sys.argv[1]+'/young_darkskinned_male_diffuse.png').convert('RGB').resize((2048,2048))).astype(float)/255
lite=np.asarray(Image.open(sys.argv[1]+'/young_lightskinned_male_diffuse.png').convert('RGB').resize((2048,2048))).astype(float)/255
def lines(img,cov,s1,s2,amp):
    # painted creases become real grooves: what is darker than its surroundings lies deeper (metres)
    l=np.log(np.maximum(img.mean(2),.02));c=cov.astype(float);g=lambda a,s:nd.gaussian_filter(a*c,s)/np.maximum(nd.gaussian_filter(c,s),.05)
    return np.clip(g(l,s1)-g(l,s2),-.25,.12)*amp*nd.gaussian_filter(nd.binary_erosion(cov,iterations=6).astype(float),2)
def cells(shape,size,cov):
    # skin's own net of fine lines
    n=int(shape[0]*shape[1]/size**2);p=rng.random((n,2))*shape;yy,xx=np.nonzero(cov);d,_=cKDTree(p).query(np.stack([yy,xx],1)+.5,2)
    h=np.zeros(shape);h[yy,xx]=np.clip((d[:,1]-d[:,0])/size*2.2,0,1)-.7;return h
def tilt(h,mm): # slopes of a height in metres, sheet v runs up
    gy,gx=np.gradient(h/(mm*1e-3));return np.stack([gx,-gy],2)
def crop(a): return np.asarray(Image.fromarray(np.uint8(a*255)).crop((1160,1636,1574,2032)).resize((hand.shape[1],hand.shape[0]),Image.BICUBIC)).astype(float)/255
ch,cb=z['ch'],z['cb']
hh=lines(crop(tex),ch,1.2,9,.0022)+lines(crop(lite),ch,1.2,9,.0022)
palm=np.clip(((crop(tex)*[.3,.5,.2]).sum(2)-.36)/.2,0,1);palm=nd.gaussian_filter(palm,3)
hh+=cells(ch.shape,4.2,ch)*.000035*(1-palm)+cells(ch.shape,8,ch)*.00003*(1-palm)
def veins(shape,paths,wide,high):
    # soft cords under the skin, each a smooth line through a few points, thinning out at its ends
    from scipy.interpolate import CubicSpline
    h=np.zeros(shape);yy,xx=np.mgrid[:shape[0],:shape[1]]
    for q in paths:
        q=np.array(q,float);t=np.r_[0,np.cumsum(np.linalg.norm(np.diff(q[:,:2],axis=0),axis=1))];n=int(t[-1]*2);u=np.linspace(0,t[-1],n);p=CubicSpline(t,q[:,:2])(u)
        p+=np.stack([np.sin(u*.11+q[0,0])+.6*np.sin(u*.047+1),np.cos(u*.13+q[0,1])],1)*wide*.55
        lo=np.maximum(np.int32(p.min(0)-5*wide),0);hi=np.int32(p.max(0)+5*wide);box=np.s_[lo[1]:hi[1],lo[0]:hi[0]]
        d,i=cKDTree(p).query(np.stack([xx[box].ravel()+.5,yy[box].ravel()+.5],1));f=np.clip(np.minimum(u,t[-1]-u)/(9*wide),0,1)[i]
        h[box]=np.maximum(h[box],(np.exp(-(d/wide)**2)*high*(.25+.75*f)*np.clip(f*4,0,1)).reshape(xx[box].shape))
    return h
ARM=[[(1536,322),(1490,330),(1440,322),(1380,338),(1330,352),(1280,346)],[(1440,322),(1400,306),(1350,300),(1300,282)],[(1530,418),(1480,420),(1420,418),(1360,424),(1300,410),(1240,404)],[(1420,418),(1390,440),(1340,452)],[(1330,352),(1300,380),(1300,412)],[(1240,404),(1200,392),(1140,388),(1090,376)]]
arm=ARM+[[(1574-x,y) for x,y in q] for q in ARM]
vb=veins(cb.shape,arm,2.3,.00042)
H=hand[...,:2]*1.35+tilt(hh,19/39/1.68)
grain=np.zeros(cb.shape);skin_=cb.copy();skin_[1610:,680:1600]=0;grain=cells(cb.shape,3.4,skin_)*.00004+cells(cb.shape,7,skin_)*.00005
hh-=hh[ch].mean()
bb=vb+grain+(lines(tex,cb,1.2,8,.0012)+lines(lite,cb,1.2,8,.0012))*.6
B=body[...,:2]*1.35+tilt(bb,.75)
def pack(s,hol):
    m=np.linalg.norm(s,axis=2,keepdims=True);s=s/np.maximum(1,(m/.9)**1.6)
    n=np.concatenate([s,np.ones(s.shape[:2]+(1,))],2);n/=np.linalg.norm(n,axis=2,keepdims=True)
    open_=np.clip(.75+np.where(hol>0,hol*.45,hol)*70,0,1)
    return np.uint8(np.round(np.clip(np.stack([n[...,0]*.5+.5,n[...,1]*.5+.5,open_],2),0,1)*255))
o=pack(B,body[...,2]*1.25);h=pack(H,hand[...,2]*1.25+hh*.4)
yy,xx=np.mgrid[:2048,:2048];zone=(xx>=1296)&(yy>=560)&(yy<1766)&(xx-1296>-1);keep=np.array([128,128,191],np.uint8)
ch_=nd.binary_dilation(ch,iterations=8);assert not cb[600:600+h.shape[0],1351:1351+h.shape[1]].any();o[600:600+h.shape[0],1351:1351+h.shape[1]]=np.where(ch_[...,None],h,keep)
Image.fromarray(o).save('out/sculpt_relief.png',optimize=True);Image.fromarray(h).save('out/rh.png')
import os;print(os.path.getsize('out/sculpt_relief.png'),h.shape)
