import sys
P='/home/user/unity-spark-gm/scripts/player-models/'
src=open(P+'build_players.py').read().split('# ---- skeleton')[0]
D=sys.argv[1];sys.argv=['x',D,'/tmp/claude-0/-home-user/a69a4e45-4e03-59d0-aace-17123f95f7a7/scratchpad/hbm/out/tmp'];sys.path.insert(0,P);__file__=P+'build_players.py'
exec(src)
from PIL import ImageDraw
W=json.load(open(SRC/'rigs/default_weights.mhw'))['weights']
hv=np.zeros(NV)
for b,r in W.items():
    if b.startswith(('finger','metacarpal','wrist')):
        r=np.array(r); 
        if len(r): hv[r[:,0].astype(int)]+=r[:,1]
b=in_group('body')
im=Image.open('/tmp/claude-0/-home-user/a69a4e45-4e03-59d0-aace-17123f95f7a7/scratchpad/dl/rel/MakeHuman.app/Contents/Resources/makehuman/data/skins/textures/young_darkskinned_male_diffuse.png').convert('RGB').resize((2048,2048));dr=ImageDraw.Draw(im)
for f,t in zip(FV[b],FUV[b]):
    q=[(UV[i][0]*2048,(1-UV[i][1])*2048) for i in t]
    h=hv[f].mean();c=(255,0,0) if h>.5 and OPEN[f][:,0].mean()>0 else (0,0,255) if h>.5 else (0,255,0)
    dr.polygon(q,outline=c)
im.resize((1400,1400)).save('/tmp/claude-0/-home-user/a69a4e45-4e03-59d0-aace-17123f95f7a7/scratchpad/hbm/out/uv.png')
