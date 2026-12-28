import sys,numpy as np
P='/home/user/unity-spark-gm/scripts/player-models/'
raw=np.load(sys.argv[1]+'/3dobjs/base.npz')
text=raw['fgstr'].tobytes().decode();cuts=list(raw['fgidx'])+[len(text)]
G=[text[cuts[i]:cuts[i+1]] for i in range(len(cuts)-1)];b=raw['group']==G.index('body')
np.savez('out/uv.npz',fv=raw['fvert'][b],fuv=raw['fuvs'][b],uv=raw['texco'])
