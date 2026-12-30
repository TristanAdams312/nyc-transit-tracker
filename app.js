// NYC transit tracker. Needs MapLibre and a Source (source.demo.js or source.live.js).
const Geo={
  decode(s){const o=[];let i=0,a=0,b=0;const n=()=>{let r=0,k=0,c;do{c=s.charCodeAt(i++)-63;r|=(c&31)<<k;k+=5}while(c>=32);return r&1?~(r>>1):r>>1};while(i<s.length){a+=n();b+=n();o.push([b/1e5,a/1e5])}return o},
  dist(p,q){const x=(q[0]-p[0])*84330,y=(q[1]-p[1])*110950;return Math.hypot(x,y)},
  bearing(p,q){return(Math.atan2((q[0]-p[0])*84330,(q[1]-p[1])*110950)*180/Math.PI+360)%360},
  measure(p){const c=[0];for(let i=1;i<p.length;i++)c.push(c[i-1]+this.dist(p[i-1],p[i]));return{p,c,len:c[c.length-1]}},
  idx(L,d){let a=0,b=L.c.length-1;while(b-a>1){const m=a+b>>1;L.c[m]<=d?a=m:b=m}return a},
  at(L,d){d=Math.max(0,Math.min(L.len,d));const i=this.idx(L,d),p=L.p[i],q=L.p[i+1]||p,s=(L.c[i+1]-L.c[i])||1,t=(d-L.c[i])/s;return{ll:[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t],b:this.bearing(p,q)}},
  slice(L,a,b){if(b<=a)return[];const i=this.idx(L,a),j=this.idx(L,b);return[this.at(L,a).ll,...L.p.slice(i+1,j+1),this.at(L,b).ll]}
};
const Names={nice(s){
  s=s.replace(/^(SELECT BUS( SERVICE)?|LTD|LIMITED)\s+/,'').replace(/\s+via .*$/,'').replace(/\s*CROSS(TOWN|TWN)\b/,'').replace(/\s+/g,' ').trim();
  const fix={WSHNGTN:'Washington',WASHINGTON:'Washington',YRKVLLE:'Yorkville',CHLSEA:'Chelsea',CLOISTRS:'Cloisters',WESTSIDE:'West Side',NICH:'Nicholas',FDR:'FDR',LES:'LES',CTR:'Center',GW:'GW',FT:'Fort'};
  if(s===s.toUpperCase()||/^[A-Z ]{6,}/.test(s))s=s.replace(/[A-Za-z]+/g,w=>fix[w]||w[0].toUpperCase()+w.slice(1).toLowerCase());
  return s.replace(/\s*\/\s*/g,' / ').replace(/(\d)(St|Nd|Rd|Th)\b/g,(m,a,b)=>a+b.toLowerCase()).replace(/(\d)Av\b/g,'$1 Av')}};
{
const $=i=>document.getElementById(i),root=document.documentElement;
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const now=()=>Date.now()/1000;
const on={subway:true,bus:!Source.noBus,rail:true};if(Source.noBus)document.getElementById('m-bus').hidden=true;let only=null,sel=null,station=null,view='near',me=null,meMarker=null,follow=false,fleet=[],D,map,segs=new Map();
const dark=()=>root.dataset.theme?root.dataset.theme=='dark':matchMedia('(prefers-color-scheme:dark)').matches;

// ---- geometry of a trip
function seg(a,b){ // track between two subway stops, in travel direction
  const k=a+'>'+b;if(segs.has(k))return segs.get(k);
  let g=D.pairs[k]?Geo.decode(D.pairs[k]):D.pairs[b+'>'+a]?Geo.decode(D.pairs[b+'>'+a]).reverse():null;
  if(!g){const p=D.stops[a],q=D.stops[b];g=p&&q?[[p[1],p[0]],[q[1],q[0]]]:null}
  const m=g&&Geo.measure(g);segs.set(k,m);return m}
function place(v,t){
  if(v.gps)return Source.glide(v,t);
  const c=v.calls;let i=0;while(i<c.length-1&&c[i+1].arr<=t)i++;
  if(i>=c.length-1||t<=c[i].dep||t<c[i].arr){const nx=c[Math.min(i+1,c.length-1)];return{ll:c[i].ll,b:leg(v,i,0)?.b??0,i,stopped:true,next:t<c[i].dep?c[i]:nx,f:0}}
  const f=Math.min(1,(t-c[i].dep)/Math.max(1,c[i+1].arr-c[i].dep));const e=f*f*(3-2*f)*.6+f*.4,p=leg(v,i,e);
  return{ll:p.ll,b:p.b,i,next:c[i+1],f:e}}
function leg(v,i,f){const c=v.calls,a=c[i],b=c[i+1];if(!b)return i?{ll:a.ll,b:leg(v,i-1,1).b}:{ll:a.ll,b:0};
  if(v.line)return Geo.at(v.line,a.d+(b.d-a.d)*f);const s=seg(a.id,b.id);return s?Geo.at(s,s.len*f):{ll:a.ll,b:Geo.bearing(a.ll,b.ll)}}
function ahead(v,p){ // the rest of the trip as a line
  if(v.gps||v.mode!='subway'&&!v.line)return null;
  const c=v.calls;if(v.line)return Geo.slice(v.line,c[p.i].d+((c[p.i+1]||c[p.i]).d-c[p.i].d)*p.f,c[c.length-1].d);
  const o=[p.ll];for(let i=p.i;i<c.length-1;i++){const s=seg(c[i].id,c[i+1].id);if(s)o.push(...(i==p.i?Geo.slice(s,s.len*p.f,s.len):s.p))}return o}

// ---- map style
function style(){
  const k=dark(),c=k?{land:'#1b1d20',water:'#10202b',park:'#1d2a22',road:'#2f3237',big:'#3a3e44',bld:'#23262a',txt:'#a4a9b0',halo:'#1b1d20',st:'#f4f4f2',in:'#1b1d20'}:{land:'#f4f4f1',water:'#c3dbe8',park:'#dde9d5',road:'#ffffff',big:'#ffffff',bld:'#e9e9e5',txt:'#6a6e73',halo:'#f4f4f1',st:'#111111',in:'#ffffff'};
  const w=(a,b,d)=>['interpolate',['exponential',1.5],['zoom'],11,a,14,b,18,d],T='transportation';
  const cls=(...x)=>['match',['get','class'],x,true,false],src='base',R=['Noto Sans Regular'],B=['Noto Sans Bold'];
  const lay=(id,type,l,o)=>({id,type,source:src,'source-layer':l,...o});
  return{version:8,glyphs:Source.glyphs,sources:{
    base:{type:'vector',attribution:'<a href="https://openfreemap.org">OpenFreeMap</a> © OpenMapTiles, data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',...Source.tiles},
    lines:{type:'geojson',data:lineData()},stations:{type:'geojson',data:stationData()},sel:{type:'geojson',data:empty()},fleet:{type:'geojson',data:empty()}},
  layers:[{id:'bg',type:'background',paint:{'background-color':c.land}},
    lay('park','fill','park',{paint:{'fill-color':c.park}}),
    lay('green','fill','landcover',{filter:cls('grass','wood'),paint:{'fill-color':c.park}}),
    lay('water','fill','water',{paint:{'fill-color':c.water}}),
    lay('bld','fill','building',{minzoom:14,paint:{'fill-color':c.bld,'fill-opacity':['interpolate',['linear'],['zoom'],14,0,15,1]}}),
    ...(k?[]:[lay('case','line',T,{minzoom:12,filter:cls('primary','secondary','tertiary','trunk','motorway'),paint:{'line-color':'#dcdcd8','line-width':w(1.5,6,28)}})]),
    lay('minor','line',T,{minzoom:12,filter:cls('minor','service'),layout:{'line-cap':'round'},paint:{'line-color':k?c.road:'#e6e6e2','line-width':w(.4,2.2,18)}}),
    ...(k?[]:[lay('minor2','line',T,{minzoom:14,filter:cls('minor'),layout:{'line-cap':'round'},paint:{'line-color':c.road,'line-width':w(.2,1.4,16)}})]),
    lay('major','line',T,{filter:cls('primary','secondary','tertiary','trunk','motorway'),layout:{'line-cap':'round'},paint:{'line-color':c.big,'line-width':w(1,4.5,25)}}),
    lay('street','symbol','transportation_name',{minzoom:13,layout:{'symbol-placement':'line','text-field':['coalesce',['get','name:en'],['get','name']],'text-font':R,'text-size':['interpolate',['linear'],['zoom'],13,10,17,14]},paint:{'text-color':c.txt,'text-halo-color':c.halo,'text-halo-width':1.5}}),
    {id:'lines',type:'line',source:'lines',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['get','c'],'line-width':['interpolate',['linear'],['zoom'],10,1.4,14,3.2,17,6],'line-offset':['interpolate',['linear'],['zoom'],10,['*',['get','o'],1.2],14,['*',['get','o'],3.2],17,['*',['get','o'],6]],'line-opacity':.85}},
    {id:'sel-case',type:'line',source:'sel',filter:['==',['geometry-type'],'LineString'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':k?'#000':'#fff','line-width':11}},
    {id:'sel-line',type:'line',source:'sel',filter:['==',['geometry-type'],'LineString'],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['get','c'],'line-width':7}},
    lay('place','symbol','place',{filter:cls('neighbourhood','suburb','quarter','city','town'),maxzoom:14,layout:{'text-field':['coalesce',['get','name:en'],['get','name']],'text-font':R,'text-size':12,'text-max-width':7},paint:{'text-color':c.txt,'text-halo-color':c.halo,'text-halo-width':1.5}}),
    {id:'stations',type:'circle',source:'stations',minzoom:11.5,paint:{'circle-radius':['interpolate',['linear'],['zoom'],11.5,2,14,4.5,17,8],'circle-color':c.in,'circle-stroke-color':c.st,'circle-stroke-width':['interpolate',['linear'],['zoom'],11.5,1,15,2.2]}},
    {id:'station-names',type:'symbol',source:'stations',minzoom:13.6,layout:{'text-field':['get','n'],'text-font':B,'text-size':13,'text-anchor':'top','text-offset':[0,.8],'text-max-width':8},paint:{'text-color':c.st,'text-halo-color':c.halo,'text-halo-width':2}},
    {id:'sel-stops',type:'circle',source:'sel',filter:['==',['geometry-type'],'Point'],paint:{'circle-radius':5,'circle-color':c.in,'circle-stroke-color':['get','c'],'circle-stroke-width':3}},
    {id:'sel-names',type:'symbol',source:'sel',minzoom:12,filter:['==',['geometry-type'],'Point'],layout:{'text-field':['get','n'],'text-font':B,'text-size':13,'text-anchor':'left','text-offset':[.9,0],'text-max-width':9},paint:{'text-color':c.st,'text-halo-color':c.halo,'text-halo-width':2}},
    {id:'dots',type:'circle',source:'fleet',maxzoom:12.6,filter:['all',['!=',['get','m'],'subway'],['!',['get','sel']]],paint:{'circle-radius':['interpolate',['linear'],['zoom'],9,1.8,12.6,4],'circle-color':['get','c'],'circle-stroke-color':c.in,'circle-stroke-width':1}},
    ...['bus','rail','subway'].flatMap(m=>[
      {id:'arrow-'+m,type:'symbol',source:'fleet',minzoom:m=='subway'?11:12.6,filter:['all',['==',['get','m'],m],['get','go'],['!',['get','sel']]],layout:arrow(m)},
      {id:'v-'+m,type:'symbol',source:'fleet',minzoom:m=='subway'?0:12.6,filter:['all',['==',['get','m'],m],['!',['get','sel']]],layout:pill()}]),
    {id:'arrow-sel',type:'symbol',source:'fleet',filter:['all',['get','sel'],['get','go']],layout:arrow('sel')},
    {id:'v-sel',type:'symbol',source:'fleet',filter:['get','sel'],layout:pill(1.35)}]}}
const size=k=>['interpolate',['linear'],['zoom'],10,.42*k,13,.72*k,16,1*k];
const pill=(k=1)=>({'icon-image':['get','icon'],'icon-size':size(k),'icon-allow-overlap':true,'icon-ignore-placement':true});
const arrow=m=>({'icon-image':['concat',m=='subway'?'arr|':'arrw|',['get','c']],'icon-size':size(m=='sel'?1.35:1),'icon-rotate':['get','b'],'icon-rotation-alignment':'map','icon-allow-overlap':true,'icon-ignore-placement':true});
const empty=()=>({type:'FeatureCollection',features:[]});
const F=(geometry,properties)=>({type:'Feature',geometry,properties});
function lineData(){const f=[];
  if(on.subway)for(const[g,cs]of D.lines){const co=Geo.decode(g);cs.forEach((c,i)=>f.push(F({type:'LineString',coordinates:co},{c,o:i-(cs.length-1)/2})))}
  if(on.rail)for(const s of['lirr','mnr'])for(const[r,g]of D[s].lines)f.push(F({type:'LineString',coordinates:Geo.decode(g)},{c:D[s].routes[r].c,o:0}));
  return{type:'FeatureCollection',features:f}}
function stationData(){const f=[];
  if(on.subway)for(const id in D.stops){const s=D.stops[id];f.push(F({type:'Point',coordinates:[s[1],s[0]]},{id,n:s[2]}))}
  if(on.rail)for(const s of['lirr','mnr'])for(const id in D[s].stops){const x=D[s].stops[id];f.push(F({type:'Point',coordinates:[x[1],x[0]]},{id:s+':'+id,n:x[2]}))}
  return{type:'FeatureCollection',features:f}}

// ---- vehicle pictures, drawn once per route
function icon(id){
  const[kind,a,color,text]=id.split('|'),c=document.createElement('canvas'),x=c.getContext('2d'),r=2;
  if(kind[0]=='a'){const s=kind=='arrw'?84:52;c.width=c.height=s*r;x.scale(r,r);x.translate(s/2,s/2);x.beginPath();const y=-s/2+2;x.moveTo(0,y);x.lineTo(8,y+11);x.lineTo(-8,y+11);x.closePath();x.fillStyle=a;x.strokeStyle='#fff';x.lineWidth=2.5;x.lineJoin='round';x.stroke();x.fill()}
  else{const font='700 '+(kind=='subway'?18:13)+'px "Helvetica Neue",Helvetica,Arial,sans-serif';x.font=font;const h=kind=='subway'?30:24,w=kind=='subway'?Math.max(30,x.measureText(a).width+14):x.measureText(a).width+14;
    c.width=Math.ceil(w+6)*r;c.height=(h+6)*r;x.scale(r,r);x.beginPath();x.roundRect(3,3,w,h,kind=='subway'?h/2:6);x.fillStyle=color;x.strokeStyle='#fff';x.lineWidth=4;x.stroke();x.fill();x.font=font;x.fillStyle=text;x.textAlign='center';x.textBaseline='middle';x.fillText(a,3+w/2,3+h/2+1)}
  if(!map.hasImage(id))map.addImage(id,x.getImageData(0,0,c.width,c.height),{pixelRatio:r})}

// ---- drawing loop
const shown=v=>on[v.mode]&&(!only||only==v.mode+v.route)||sel&&v.id==sel.id;
function draw(){
  if(!map.getSource('fleet'))return;const t=now();fleet=Source.vehicles(t);
  const b=map.getBounds(),mx=.01,W=b.getWest()-mx,E=b.getEast()+mx,S=b.getSouth()-mx,N=b.getNorth()+mx,f=[];
  if(sel){const s=fleet.find(v=>v.id==sel.id);if(s)sel=s;else{sel=null;follow=false;panel()}}
  for(const v of fleet){if(!shown(v)||v.hid&&v.id!=sel?.id)continue;const p=place(v,t);if(!p||!p.ll)continue;const is=sel&&v.id==sel.id;
    if(is){sel.p=p;if(follow&&!map.isMoving())map.easeTo({center:p.ll,duration:240,easing:x=>x,padding:pad()})}
    else if(p.ll[0]<W||p.ll[0]>E||p.ll[1]<S||p.ll[1]>N)continue;
    f.push(F({type:'Point',coordinates:p.ll},{id:v.id,m:v.mode,c:v.color,b:p.b||0,go:p.b!=null,sel:!!is,icon:[v.mode,v.label,v.color,v.text].join('|')}))}
  map.getSource('fleet').setData({type:'FeatureCollection',features:f});
  const g=[];if(sel&&sel.p){const l=ahead(sel,sel.p),c={c:sel.color};if(l&&l.length>1)g.push(F({type:'LineString',coordinates:l},c));
    for(const x of upcoming(sel,t))if(x.ll)g.push(F({type:'Point',coordinates:x.ll},{...c,n:x.name}))}
  map.getSource('sel').setData({type:'FeatureCollection',features:g})}
const upcoming=(v,t)=>v.calls.filter(c=>c.dep>t&&!c.ghost);
const pad=()=>innerWidth<900?{bottom:$('sheet').offsetHeight,top:70,left:0,right:0}:{left:400,top:0,bottom:0,right:0};

// ---- panel
const mins=s=>{const m=Math.floor(s/60);return m<1?'now':m+' min'};
const toward=v=>v.dest?'to '+v.dest:v.mode=='bus'?'Bus '+v.label:v.label;
function badge(v){const b=el('span','b '+v.mode,v.label);b.style.setProperty('--c',v.color);b.style.setProperty('--t',v.text);return b}
function sign(lead,title,sub,close){const h=$('sign');h.textContent='';if(lead)h.append(lead);const d=el('div');d.append(el('h1','',title));if(sub)d.append(el('p','',sub));h.append(d);if(close){const x=el('button','x','×');x.setAttribute('aria-label','Close');x.onclick=()=>{sel=station=null;follow=false;view='near';panel();draw()};h.append(x)}}
function row(v,call,where,t,more){const r=el('button','row'),k=el('span','k'),g=el('span','g'),w=el('span','w',mins(call.arr-t));k.append(badge(v));g.append(el('b','',toward(v)));if(where)g.append(el('small','',where));if(more.length)w.append(el('small','','then '+more.map(c=>Math.floor((c.arr-t)/60)).join(', ')));r.append(k,g,w);r.onclick=()=>pick(v);return r}
function boards(test,t){ // next arrivals grouped by line and direction
  const g=new Map();for(const v of fleet){if(!on[v.mode]||only&&only!=v.mode+v.route)continue;let best=null;for(const c of v.calls){if(c.arr<t||c.ghost||!c.ll||!v.partial&&c===v.calls[v.calls.length-1])continue;const d=test(c,v);if(d!=null&&(!best||d<best.d))best={d,call:c,v}}
    if(best){const k=v.mode+v.route+'|'+(v.dir??v.dest);(g.get(k)||g.set(k,[]).get(k)).push(best)}}
  return[...g.values()].map(a=>{const d=Math.min(...a.map(x=>x.d));return a.filter(x=>x.d<d+40).sort((x,y)=>x.call.arr-y.call.arr)})}
function panel(){
  const t=now(),b=$('body'),y=b.scrollTop,out=[];$('m-lines').setAttribute('aria-expanded',view=='lines');
  if(sel){const up=upcoming(sel,t),n=up[0],p=sel.p||place(sel,t);
    sign(badge(sel),toward(sel),n?(p.stopped&&n.arr<=t?'At '+n.name:'Next stop '+n.name+(n.arr-t<60?', arriving now':', '+mins(n.arr-t))):sel.status||'',true);
    const u=el('ul','stops');u.style.setProperty('--c',sel.color);for(const c of up){const l=el('li');l.append(el('span','',c.name),el('time','',c.arr<=t?'here':mins(c.arr-t)));u.append(l)}
    out.push(up.length?u:el('p','empty',sel.status||'No stop times for this one yet.'))}
  else if(view=='lines'){sign(null,'Show one line',only?'Tap it again to show everything':'Tap a line to hide the rest',true);
    for(const[m,h]of[['subway','Subway'],['bus','Buses running now'],['rail','Commuter rail']]){const s=new Map(fleet.filter(v=>v.mode==m).map(v=>[v.route,v]));if(!s.size)continue;out.push(el('h2','',h));const d=el('div','pick');
      for(const v of[...s.values()].sort((a,b)=>a.label.localeCompare(b.label,'en',{numeric:true}))){const k=v.mode+v.route,e=el('button','b '+m,v.label);e.style.setProperty('--c',v.color);e.style.setProperty('--t',v.text);e.setAttribute('aria-pressed',only==k);e.onclick=()=>{only=only==k?null:k;if(only&&!on[m])flip(m);panel();draw()};d.append(e)}out.push(d)}}
  else if(station){sign(null,station.n,'Next arrivals',true);const g=boards(c=>station.ids?station.ids.includes(c.id)?0:null:Geo.dist(c.ll,station.ll)<180?0:null,t).sort((a,b)=>a[0].call.arr-b[0].call.arr);
    for(const a of g)out.push(row(a[0].v,a[0].call,'',t,a.slice(1,3).map(x=>x.call)));if(!g.length)out.push(el('p','empty','No arrivals to show here right now.'))}
  else if(me){sign(null,'Near you',Source.startName||'Next '+(Source.noBus?'trains':'trains and buses')+' within a 10 minute walk',false);
    const g=boards(c=>{const d=Geo.dist(c.ll,me);return d<750?d:null},t).sort((a,b)=>a[0].d-b[0].d).slice(0,14);
    for(const a of g){const w=Math.round(a[0].d*1.25/80);out.push(row(a[0].v,a[0].call,a[0].call.name+', '+(w<1?'right here':w+' min walk'),t,a.slice(1,3).map(x=>x.call)))}
    if(!g.length)out.push(el('p','empty','Nothing is due within a 10 minute walk.'))}
  else{sign(null,Source.noBus?'Trains near you':'Trains and buses near you','Use your location to see what is coming',false);const p=el('p','empty'),q=el('button','plain','Show where I am');q.onclick=locate;p.append(q);out.push(p)}
  b.replaceChildren(...out);b.scrollTop=y;fit()}
function fit(){root.style.setProperty('--sheet',$('sheet').offsetHeight+'px')}
function pick(v){sel=v;station=null;view='near';sel.p=place(v,now());$('body').scrollTop=0;follow=true;$('locate').classList.remove('on');draw();panel();Source.detail?.(v,()=>{if(sel?.id==v.id){draw();panel()}});map.flyTo({center:sel.p.ll,zoom:Math.max(map.getZoom(),14.6),duration:700,padding:pad()})}
function flip(m){on[m]=!on[m];$('m-'+m).setAttribute('aria-pressed',on[m]);map.getSource('lines').setData(lineData());map.getSource('stations').setData(stationData())}
function locate(){
  Source.locate(ll=>{const first=!me;me=ll;if(!meMarker)meMarker=new maplibregl.Marker({element:el('div','me')}).setLngLat(ll).addTo(map);meMarker.setLngLat(ll);
    if(first||locate.go){locate.go=false;map.flyTo({center:ll,zoom:15,duration:first?0:700,padding:pad()});$('locate').classList.add('on')}if(!sel&&!station&&view=='near')panel()},
    m=>{$('note').textContent=m;setTimeout(()=>{$('note').textContent=Source.note||''},8000)})}

// ---- start
async function start(){
  D=await(await fetch('data.json')).json();await Source.init(D,x=>{$('note').textContent=x||''});$('note').textContent=Source.note||'';
  const packs={},pack=k=>packs[k]||=fetch('tiles/'+k+'.json').then(r=>r.ok?r.json():null).catch(()=>{delete packs[k];return null});
  const unzip=s=>new Response(new Blob([Uint8Array.from(atob(s),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  maplibregl.addProtocol('own',async({url})=>{ // the page's own map files; a missing one is just blank
    const u=decodeURIComponent(url.slice(6));let e;
    if(!u.startsWith('t/'))e=u.endsWith('0-255')&&(await pack(u.split('/')[0].replace(/ /g,'-')))?.gz;
    else{const[z,x,y]=u.slice(2,-4).split('-').map(Number);e=(await pack(z<=12?'lo':(x>>z-12)+'-'+(y>>z-12)))?.[z+'-'+x+'-'+y]}
    return{data:e?await unzip(e):new ArrayBuffer(0)}});
  map=new maplibregl.Map({container:'map',style:style(),center:Source.start,zoom:14.6,minZoom:9.5,maxZoom:18,maxBounds:Source.bounds,attributionControl:false,dragRotate:false,pitchWithRotate:false});
  map.touchZoomRotate.disableRotation();map.addControl(new maplibregl.AttributionControl({compact:true}),'bottom-left');
  map.on('styleimagemissing',e=>icon(e.id));
  map.on('dragstart',()=>{follow=false;$('locate').classList.remove('on')});
  map.on('click',e=>{const q=[[e.point.x-14,e.point.y-14],[e.point.x+14,e.point.y+14]],h=map.queryRenderedFeatures(q,{layers:['v-sel','v-subway','v-rail','v-bus','dots','stations','station-names'].filter(l=>map.getLayer(l))});
    const near=(a)=>a.sort((x,y)=>d2(x,e)-d2(y,e))[0],d2=(f,e)=>{const p=map.project(f.geometry.coordinates);return(p.x-e.point.x)**2+(p.y-e.point.y)**2};
    const v=near(h.filter(f=>f.source=='fleet')),s=near(h.filter(f=>f.source=='stations'));
    if(v){const x=fleet.find(z=>z.id==v.properties.id);if(x)return pick(x)}
    if(s){sel=null;follow=false;view='near';const rail=s.properties.id.includes(':');station={n:s.properties.n,ll:s.geometry.coordinates,ids:rail&&!Source.live?null:[s.properties.id]};draw();panel();return}
    if(sel||station){sel=station=null;follow=false;draw();panel()}});
  const ready=()=>{$('load').hidden=true;document.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show');document.querySelector('.maplibregl-ctrl-attrib')?.removeAttribute('open');draw()};map.once('load',ready);
  setInterval(()=>{if(!document.hidden)draw()},250);setInterval(()=>{if(!document.hidden&&!$('body').matches(':active'))panel()},5000);
  const restyle=()=>{map.setStyle(style(),{diff:false});map.once('styledata',draw)};new MutationObserver(restyle).observe(root,{attributes:true,attributeFilter:['data-theme']});matchMedia('(prefers-color-scheme:dark)').addEventListener('change',restyle);
  for(const b of document.querySelectorAll('[data-m]'))b.onclick=()=>{flip(b.dataset.m);if(sel&&!on[sel.mode]){sel=null;follow=false}draw();panel()};
  $('m-lines').onclick=()=>{view=view=='lines'?'near':'lines';sel=station=null;follow=false;draw();panel()};
  $('locate').onclick=()=>{sel=station=null;follow=false;view='near';locate.go=true;locate();panel()};
  $('grip').onclick=()=>{const s=$('sheet').classList;if(s.contains('tall')){s.remove('tall');s.add('low')}else if(s.contains('low'))s.remove('low');else s.add('tall');fit()};
  new ResizeObserver(fit).observe($('sheet'));
  fleet=Source.vehicles(now());panel();if(Source.auto)locate();
  window.__t={pick,fleet:()=>fleet,map,now}}
start().catch(e=>{$('load').textContent='The map could not load. Check your connection and reopen this page.';console.error(e)})
}
