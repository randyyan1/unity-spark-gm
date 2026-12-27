# ray.py: quick clay render with embree. shade(v,t,centre,tall,yaw,w,h)
import numpy as np,trimesh
from PIL import Image
def shade(v,t,c,tall,yaw,w,h,pitch=0,light=(-.5,.7,.6)):
    m=trimesh.Trimesh(v,t,process=False)
    a=yaw;f=np.array([np.sin(a)*np.cos(pitch),np.sin(pitch),np.cos(a)*np.cos(pitch)]);r=np.array([np.cos(a),0,-np.sin(a)]);u=np.cross(f,r)
    px=tall/h;gx,gy=np.meshgrid((np.arange(w)-w/2+.5)*px,-(np.arange(h)-h/2+.5)*px)
    o=np.array(c)+gx.ravel()[:,None]*r+gy.ravel()[:,None]*u+f*2
    d=np.tile(-f,(len(o),1))
    loc,ri,ti=m.ray.intersects_location(o,d,multiple_hits=False)
    n=m.vertex_normals; b=trimesh.triangles.points_to_barycentric(m.triangles[ti],loc); nn=(n[m.faces[ti]]*b[...,None]).sum(1);nn/=np.linalg.norm(nn,axis=1)[:,None]
    l=light[0]*r+light[1]*u+light[2]*f;l/=np.linalg.norm(l)
    s=np.clip(nn@l,0,1)*.8+.12+.12*np.clip(nn@(-l),0,1)
    im=np.full((w*h,3),.16);im[ri]=s[:,None]*[.95,.8,.7]
    return Image.fromarray((np.clip(im,0,1)**(1/2.2)*255).reshape(h,w,3).astype('u1'))
