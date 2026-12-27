import sys,numpy as np
P=sys.argv[1]+'/';D=sys.argv[2];sc=sys.argv[3]
src=open(P+'build_players.py').read().split('# ---- age -')[0].replace("HERE / 'sculpt.npz'",repr(sc))
sys.argv=['x',D,'out/tmp'];sys.path.insert(0,P);__file__=P+'build_players.py';exec(src)
root=J['HandL'];d=J['FingersL']-root;L=np.linalg.norm(d);sc=L/.0964;al=d/L
N=lambda v:v/np.linalg.norm(v)
ac=np.array([-.484,.582,.654]);ac=N(ac-al*(ac@al));ou=np.array([-.819,-.563,-.105]);ou=N(ou-al*(ou@al)-ac*(ou@ac))
f=lambda p:np.array([(p-root)@al,(p-root)@ac,(p-root)@ou])/sc
c=lambda n:REST[rig['joints'][n]].mean(0)
print('hand cm',L*10)
show=lambda n,v:print(n,', '.join('%.4ff'%x for x in v))
for i,n in ((5,'little'),(4,'ring'),(3,'middle'),(2,'first')):
    h=f(c(f'finger{i}-2.L____head'));k=f(c(f'finger{i}-1.L____head'));t=f(c(f'finger{i}-3.L____tail'));e=f(c(f'finger{i}-3.L____head'))
    show(n+' mid',h);show('   tip',t);show('   base',k);r=N(N(h-k)+N(e-h));r2=N([r[0],r[2]]);show('   run',r2)
for q in ('1','2','3'): show('thumb'+q,f(c(f'finger1-{q}.L____head')))
show('thumbtip',f(c('finger1-3.L____tail')))
