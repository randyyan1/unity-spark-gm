import sys,numpy as np
from pathlib import Path
P=str(Path(__file__).resolve().parents[1])+'/'
raw=np.load(sys.argv[1]+'/3dobjs/base.npz')
text=raw['fgstr'].tobytes().decode();cuts=list(raw['fgidx'])+[len(text)]
G=[text[cuts[i]:cuts[i+1]] for i in range(len(cuts)-1)];b=raw['group']==G.index('body')
np.savez('out/uv.npz',fv=raw['fvert'][b],fuv=raw['fuvs'][b],uv=raw['texco'])
