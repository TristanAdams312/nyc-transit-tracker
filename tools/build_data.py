"""Builds data.json (lines, stations, stop patterns) from the MTA static GTFS folders."""
import csv,json,math,sys,collections,statistics
R=sys.argv[1]; out=sys.argv[2]
def rd(p): return csv.DictReader(open(f'{R}/{p}.txt',encoding='utf-8-sig'))
KX=math.cos(math.radians(40.75))*111320; KY=110950
xy=lambda la,lo:(lo*KX,la*KY)
def simp(p,tol):
    if len(p)<3: return p
    keep={0,len(p)-1}; st=[(0,len(p)-1)]
    while st:
        a,b=st.pop(); ax,ay=xy(*p[a]); bx,by=xy(*p[b]); L=math.hypot(bx-ax,by-ay); m=0;mi=None
        for i in range(a+1,b):
            x,y=xy(*p[i]); d=abs((bx-ax)*(ay-y)-(ax-x)*(by-ay))/L if L else math.hypot(x-ax,y-ay)
            if d>m: m=d;mi=i
        if m>tol: keep.add(mi); st+=[(a,mi),(mi,b)]
    return [p[i] for i in sorted(keep)]
def enc(p):
    s='';pa=po=0
    for la,lo in p:
        la=round(la*1e5);lo=round(lo*1e5)
        for v in(la-pa,lo-po):
            v=~(v<<1) if v<0 else v<<1
            while v>=32: s+=chr((32|v&31)+63); v>>=5
            s+=chr(v+63)
        pa,po=la,lo
    return s
def shapes(d):
    S=collections.defaultdict(list)
    for r in rd(d+'/shapes'): S[r['shape_id']].append((int(r['shape_pt_sequence']),float(r['shape_pt_lat']),float(r['shape_pt_lon'])))
    return {k:[(a,b) for _,a,b in sorted(v)] for k,v in S.items()}
def project(sh,pt,start=0):
    """nearest (distance, segment index, t) on the shape at or after start"""
    x,y=xy(*pt); best=(1e9,0,0)
    for i in range(start,len(sh)-1):
        ax,ay=xy(*sh[i]);bx,by=xy(*sh[i+1]);dx,dy=bx-ax,by-ay;L=dx*dx+dy*dy
        t=max(0,min(1,((x-ax)*dx+(y-ay)*dy)/L)) if L else 0
        d=math.hypot(ax+t*dx-x,ay+t*dy-y)
        if d<best[0]-.5: best=(d,i,t)
    return best
def cut(sh,a,b):
    at=lambda q:tuple(sh[q[1]][k]+q[2]*(sh[q[1]+1][k]-sh[q[1]][k]) for k in(0,1))
    return [at(a)]+sh[a[1]+1:b[1]+1]+[at(b)]
# ---- subway
P={};parent={}
for r in rd('sub/stops'):
    if r['parent_station']: parent[r['stop_id']]=r['parent_station']
    else: P[r['stop_id']]=(float(r['stop_lat']),float(r['stop_lon']),r['stop_name'])
routes={}
for r in rd('sub/routes'): routes[r['route_id']]=dict(n=r['route_short_name'],c='#'+(r['route_color'] or '808183'),t='#'+(r['route_text_color'] or 'FFFFFF'),l=r['route_long_name'])
SH=shapes('sub'); trips={r['trip_id']:(r['route_id'],r['shape_id'],r['direction_id']) for r in rd('sub/trips')}
hms=lambda s:sum(int(a)*b for a,b in zip(s.split(':'),(3600,60,1)))
T=collections.defaultdict(list)
for r in rd('sub/stop_times'): T[r['trip_id']].append((int(r['stop_sequence']),parent.get(r['stop_id'],r['stop_id']),hms(r['arrival_time']),hms(r['departure_time'])))
seqs=collections.defaultdict(collections.Counter);run=collections.defaultdict(list);pshape={};shapeuse=collections.Counter();serve=collections.defaultdict(set)
for t,v in T.items():
    v.sort(); rt,sh,di=trips[t]; s=tuple(x[1] for x in v); seqs[rt][s]+=1; shapeuse[(rt,sh,di)]+=1
    for a,b in zip(v,v[1:]):
        run[a[1],b[1]].append(b[2]-a[3])
        if sh in SH: pshape.setdefault((a[1],b[1]),(sh))
    if len(v)>2:
        for x in v: serve[x[1]].add(rt)
pairs={}
for (a,b),sh in pshape.items():
    if (b,a) in pairs: continue
    q=project(SH[sh],P[a][:2]); w=project(SH[sh],P[b][:2],q[1])
    g=cut(SH[sh],q,w) if q[0]<150 and w[0]<150 else [P[a][:2],P[b][:2]]
    pairs[a,b]=enc(simp(g,4))
runs={f'{a}>{b}':int(statistics.median(v)) for (a,b),v in run.items()}
pats={}
for rt,c in seqs.items():
    keep=[]
    for s,_ in sorted(c.items(),key=lambda z:-len(z[0])):
        j='|'.join(s)
        if not any(j in k for k in keep): keep.append(j)
    pats[rt]=[k for k in keep]
order=['1','2','3','4','5','6','7','A','C','E','B','D','F','M','N','Q','R','W','G','J','Z','L','GS','FS','H','SI']
atoms={}
done=set()
for rt in order:
    for (r,sh,di),n in sorted(shapeuse.items(),key=lambda z:-z[1]):
        if r!=rt or di!='1' or sh not in SH or n<8: continue
        S=SH[sh]; near=[]
        for sid,p in P.items():
            q=project(S,p[:2])
            if q[0]<30: near.append((q[1]+q[2],sid,q))
        near.sort()
        for u,v in zip(near,near[1:]):
            k=tuple(sorted((u[1],v[1]))); col=routes[rt]['c']
            if k not in atoms: atoms[k]=[enc(simp(cut(S,u[2],v[2]),3)),[]]
            if col not in atoms[k][1]: atoms[k][1].append(col)
lines=[[g,sorted(c)] for g,c in atoms.values()]
# ---- commuter rail
def rail(d,color):
    S=shapes(d); rts={r['route_id']:r for r in rd(d+'/routes')}; use=collections.Counter((r['route_id'],r['shape_id']) for r in rd(d+'/trips'))
    st={r['stop_id']:[round(float(r['stop_lat']),5),round(float(r['stop_lon']),5),r['stop_name']] for r in rd(d+'/stops')}
    L=[];cells=set()
    for (rt,sh),n in sorted(use.items(),key=lambda z:-len(S.get(z[0][1],[]))):
        if sh not in S: continue
        p=simp(S[sh],12); new=[];prev=None
        for q in p:
            pass
        # dense walk; keep stretches that no earlier shape of this route covers
        runp=[]
        def flush():
            if len(runp)>4: L.append([rt,enc(simp(runp,12))])
            runp.clear()
        mine=set()
        for q in S[sh]:
            x,y=xy(*q);c=(rt,round(x/250),round(y/250))
            cov=any((rt,c[1]+i,c[2]+j) in cells for i in(-1,0,1) for j in(-1,0,1))
            if cov: 
                if runp: runp.append(q)
                flush()
            else: runp.append(q)
            mine.add(c)
        flush(); cells|=mine
    return dict(routes={k:dict(n=v['route_long_name'],c='#'+(v['route_color'] or color),t='#'+(v['route_text_color'] or 'FFFFFF')) for k,v in rts.items()},stops=st,lines=L)
D=dict(routes=routes,stops={k:[round(v[0],5),round(v[1],5),v[2],sorted(serve[k],key=lambda r:order.index(r) if r in order else 99)] for k,v in P.items()},pairs={f'{a}>{b}':g for (a,b),g in pairs.items()},runs=runs,pats=pats,lines=lines,lirr=rail('li','808183'),mnr=rail('mn','808183'))
json.dump(D,open(out,'w'),separators=(',',':'))
for k,v in D.items(): print(k,len(v),len(json.dumps(v)))
print({k:len(v) for k,v in pats.items()})
