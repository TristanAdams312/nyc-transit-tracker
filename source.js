// Live data source. Trains come straight from the MTA's open feeds, which need no key.
// Buses need a key, so they go through the small relay in /worker (address set in config.js).
{
const MTA='https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/';
const SUBWAY=['nyct%2Fgtfs','nyct%2Fgtfs-ace','nyct%2Fgtfs-bdfm','nyct%2Fgtfs-g','nyct%2Fgtfs-jz','nyct%2Fgtfs-nqrw','nyct%2Fgtfs-l','nyct%2Fgtfs-si'];
const BUS=(window.BUS_API||'').replace(/\/$/,''),EVERY=20,now=()=>Date.now()/1000;
const groups={},busInfo=new Map(),last=new Map();let D,say=()=>{},lastMe=null,watch=null,preds=new Map(),bad=new Set(),trips=new Map();let busy=false,first=true;

// ---- just enough protocol buffer reading for GTFS-realtime
const td=new TextDecoder();
function msg(b){const o={};let i=0;const vi=()=>{let r=0,m=1,c;do{c=b[i++];r+=(c&127)*m;m*=128}while(c>127);return r};
  while(i<b.length){const k=vi(),f=k>>>3,w=k&7;let v;if(w==0)v=vi();else if(w==2){const n=vi();v=b.subarray(i,i+n);i+=n}else if(w==5){v=new DataView(b.buffer,b.byteOffset+i,4).getFloat32(0,true);i+=4}else if(w==1){i+=8;continue}else throw Error('bad feed');(o[f]||=[]).push(v)}return o}
const one=(m,f)=>m?.[f]?.[0],sub=(m,f)=>{const v=one(m,f);return v?msg(v):null},str=(m,f)=>{const v=one(m,f);return v?td.decode(v):''};
function feed(buf){const m=msg(new Uint8Array(buf)),h=sub(m,1);return{time:one(h,3)||now(),items:(m[2]||[]).map(e=>{const x=msg(e),u=sub(x,3),v=sub(x,4);return{id:str(x,1),
  tu:u&&{trip:trip(sub(u,1)),calls:(u[2]||[]).map(s=>{const c=msg(s),a=one(sub(c,2),2),d=one(sub(c,3),2);return{stop:str(c,4),arr:a||d,dep:d||a}}).filter(c=>c.arr)},
  veh:v&&{trip:trip(sub(v,1)),pos:sub(v,2),status:one(v,4)??2,time:one(v,5),stop:str(v,7),bus:str(sub(v,8),1)}}})}}
const trip=t=>t&&{id:str(t,1),date:str(t,3),route:str(t,5),dir:one(t,6),up:one(sub(t,1001),2)};

// ---- subway: no GPS underground, so place each train from its predicted stop times
function before(route,a,b){const k=route+a+b;if(preds.has(k))return preds.get(k);let r=null;
  for(const p of D.pats[route]||[]){const s=p.split('|');for(let i=1;i<s.length;i++)if(s[i]==a&&(b?s[i+1]==b:i==s.length-1)){r=s[i-1];break}if(r)break}preds.set(k,r);return r}
function subway(f){const T=now(),veh=new Map(f.items.filter(x=>x.veh?.trip).map(x=>[x.veh.trip.id,x.veh])),out=[];
  for(const{tu}of f.items){if(!tu)continue;const id=tu.trip.id,r=D.routes[tu.trip.route];if(!r)continue;const way=tu.calls[0]?.stop.slice(-1);
    const calls=tu.calls.map(c=>{const s=c.stop.replace(/[NS]$/,''),p=D.stops[s];return p&&{id:s,name:p[2],ll:[p[1],p[0]],arr:c.arr,dep:Math.max(c.dep,c.arr)}}).filter(Boolean);
    if(!calls.length||calls[calls.length-1].arr<T-60)continue;const v=veh.get(id),c0=calls[0];let hid=!v;
    const here=v&&v.status==1&&v.stop.replace(/[NS]$/,'')==c0.id;
    const was=trips.get(id+tu.trip.date),j=was?was.findIndex(c=>c.id==c0.id):-1,g=j>0&&was[j-1];
    if(here){c0.arr=Math.min(c0.arr,T);c0.dep=Math.max(c0.dep,Math.min(T+EVERY,c0.dep+EVERY))}
    else{c0.dep=Math.max(c0.dep,Math.min(T+EVERY+5,(calls[1]?.arr??Infinity)-15)); // wait at the platform until the feed says it left
      if(g)calls.unshift({...g,ghost:true,dep:Math.min(g.dep,T,c0.arr-20)});else{const p=before(tu.trip.route,c0.id,calls[1]?.id),q=p&&D.stops[p];if(q){const run=D.runs[p+'>'+c0.id]||90;calls.unshift({id:p,name:q[2],ll:[q[1],q[0]],arr:c0.arr-run,dep:c0.arr-run,ghost:true})}else if(c0.dep>T+90)hid=true}}
    trips.set(id+tu.trip.date,calls);
    out.push({id:'s'+id+tu.trip.date,mode:'subway',route:tu.trip.route,label:r.n,color:r.c,text:r.t,dest:calls[calls.length-1].name,dir:way+calls[calls.length-1].name,calls,hid})}
  return out}

// ---- commuter rail and buses report GPS
// A report arrives every 20 to 40 seconds, so glide to each one over about the time until the next.
function gps(id,ll,next,face,far=800){const o=last.get(id),t=now();if(o){o.seen=t;if(Geo.dist(o.ll,ll)<8){if(o.b==null)o.b=face??null;return o}}
  let b=face??o?.b??null;const m=o?Geo.dist(o.ll,ll):0;if(m>15)b=Geo.bearing(o.ll,ll);else if(b==null&&next)b=Geo.bearing(ll,next);
  const jump=!o||m>far||t-o.t>150,n={ll,b,from:jump?ll:at(o,t),t,seen:t,for:o?Math.min(45,Math.max(EVERY+2,t-o.t)):EVERY};last.set(id,n);return n}
const at=(g,t)=>{const k=Math.min(1,Math.max(0,(t-g.t)/g.for));return[g.from[0]+(g.ll[0]-g.from[0])*k,g.from[1]+(g.ll[1]-g.from[1])*k]};
function rail(sys){return f=>{const T=now(),S=D[sys],pos=new Map(),out=[];
  for(const x of f.items)if(x.veh?.pos&&one(x.veh.pos,1)&&T-(x.veh.time||T)<900)pos.set(sys=='mnr'?x.id:x.veh.trip?.id,[one(x.veh.pos,2),one(x.veh.pos,1)]);
  for(const x of f.items){if(!x.tu)continue;const r=S.routes[x.tu.trip.route];if(!r)continue;
    const calls=x.tu.calls.map(c=>{const p=S.stops[c.stop];return p&&{id:sys+':'+c.stop,name:p[2].trim(),ll:[p[1],p[0]],arr:c.arr,dep:Math.max(c.dep,c.arr)}}).filter(Boolean).sort((a,b)=>a.arr-b.arr);
    if(!calls.length||calls[calls.length-1].arr<T||calls[0].arr>T+5400)continue;
    const id=sys+x.tu.trip.id+x.tu.trip.date,ll=pos.get(sys=='mnr'?x.id:x.tu.trip.id),nx=calls.find(c=>c.dep>T),moving=ll&&calls[0].dep<T+300;
    out.push({id,mode:'rail',route:sys+x.tu.trip.route,label:r.n.replace(/ (Branch|Service)$/,''),color:r.c,text:r.t,dest:calls[calls.length-1].name,calls,gps:moving?gps(id,ll,nx?.ll,null,3500):null,hid:!moving})}
  return out}}
const busLabel=r=>r.replace(/\+$/,'-SBS').replace(/^BXM/,'BxM').replace(/^BX/,'Bx');
function buses(f){const T=now(),out=[];for(const{veh:v}of f.items){if(!v?.pos||!v.trip?.route||T-(v.time||T)>600)continue;const id='b'+v.bus,ll=[one(v.pos,2),one(v.pos,1)],i=busInfo.get(v.bus);
  const L=busLabel(v.trip.route);out.push({id,bus:v.bus,mode:'bus',route:v.trip.route,label:L,color:/SBS/.test(L)?'#0b6fb8':'#2a7f9e',text:'#ffffff',dest:i?.dest||'',calls:i?.calls||[],partial:i?.partial??true,gps:gps(id,ll,null,one(v.pos,3)==null?null:(450-one(v.pos,3))%360),status:i?.status||'Getting its stops…'})}return out} // the feed counts bearings from east, anticlockwise

// ---- polling
async function load(key,url,read){try{const r=await fetch(url,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(r.status);const f=feed(await r.arrayBuffer());groups[key]={v:read(f),t:now()};bad.delete(key)}catch(e){console.warn(key,e.message);bad.add(key);if(groups[key]&&now()-groups[key].t>180)delete groups[key]}}
async function poll(){
  if(busy)return;busy=true;
  await Promise.all([...SUBWAY.map(u=>load(u,MTA+u,subway)),load('lirr',MTA+'lirr%2Fgtfs-lirr',rail('lirr')),load('mnr',MTA+'mnr%2Fgtfs-mnr',rail('mnr')),BUS&&load('bus',BUS+'/positions',buses)]);
  busy=false;Source.loading=false;Source.down=bad.size==SUBWAY.length+2+(BUS?1:0)&&!Object.keys(groups).length;
  const n=SUBWAY.length+2+(BUS?1:0);say(bad.size==n?'No connection to the MTA right now':bad.has('bus')?'Bus positions are not loading right now':bad.size?'Some lines are not loading right now':'');
  if(last.size>9000)for(const[k,g]of last)if(now()-g.seen>600)last.delete(k);
  if(trips.size>3000)trips.clear()}
let later=[]; // a bus's next trip, back the other way
const calls=l=>l.map(a=>({id:a.stop,name:Names.nice(a.name),ll:a.ll,arr:a.arr,dep:a.arr}));
async function near(){if(!BUS||!lastMe)return;try{const r=await fetch(`${BUS}/near?lat=${lastMe[1].toFixed(4)}&lon=${lastMe[0].toFixed(4)}`);if(!r.ok)return;const g=new Map();for(const a of await r.json())if(a.arr<now()+7200)(g.get(a.bus)||g.set(a.bus,[]).get(a.bus)).push(a);
  later=[];for(const[k,i]of busInfo)if(i.partial||now()-i.t>60)busInfo.delete(k);
  for(const v of groups.bus?.v||[])if(!busInfo.has(v.bus))Object.assign(v,{calls:[],partial:true});
  for(const[bus,all]of g){all.sort((a,b)=>a.arr-b.arr);const l=all.filter(a=>a.dest==all[0].dest),L2=all.filter(a=>a.dest!=all[0].dest);if(L2.length)later.push({bus,dest:Names.nice(L2[0].dest),calls:calls(L2)});
    if(busInfo.get(bus)?.partial===false)continue;busInfo.set(bus,{dest:Names.nice(l[0].dest),partial:true,calls:calls(l)})}
  apply()}catch{}}
const apply=()=>{for(const v of groups.bus?.v||[]){const i=busInfo.get(v.bus);if(i)Object.assign(v,{dest:i.dest,calls:i.calls,partial:i.partial,status:i.status})}};
window.Source={live:true,auto:true,loading:true,noBus:!BUS,note:'',start:[-73.985,40.753],bounds:[[-74.6,40.35],[-71.8,41.95]],
  tiles:{url:'https://tiles.openfreemap.org/planet'},glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  async init(d,s){D=d;say=x=>{this.note=x;s(x)};poll().then(near);setInterval(()=>{if(!document.hidden)poll()},EVERY*1000);setInterval(()=>{if(!document.hidden)near()},45000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){poll();near()}})},
  vehicles(){const all=Object.values(groups).flatMap(g=>g.v);if(!later.length)return all;const by=new Map((groups.bus?.v||[]).map(v=>[v.bus,v]));
    return all.concat(later.filter(x=>by.has(x.bus)).map(x=>({...by.get(x.bus),id:'b'+x.bus+'later',later:true,hid:true,first:by.get(x.bus).dest,dest:x.dest,calls:x.calls,partial:true})))},
  glide(v,t){const i=Math.max(0,v.calls.findIndex(c=>c.dep>t));return{ll:at(v.gps,t),b:v.gps.b,i,f:0,next:v.calls[i],stopped:false}},
  async detail(v,done){if(v.mode!='bus'||v.later)return;try{const r=await fetch(BUS+'/bus?id='+encodeURIComponent(v.bus));if(!r.ok)throw 0;const j=await r.json();
      busInfo.set(v.bus,{dest:Names.nice(j.dest||''),partial:false,t:now(),status:j.calls.length?'':'The MTA has no stop times for this bus right now.',calls:j.calls.map(c=>({id:c.stop,name:Names.nice(c.name),ll:c.ll,arr:c.arr,dep:c.arr}))})}
    catch{if(v.calls.length)return;busInfo.set(v.bus,{dest:v.dest,partial:true,calls:v.calls,status:'Stop times did not load. Tap the bus again.'})}apply();done()},
  locate(ok,no){if(lastMe)ok(lastMe);if(watch!=null)return lastMe||no('Looking for your location…');if(!navigator.geolocation)return no('This browser cannot share your location');
    watch=navigator.geolocation.watchPosition(p=>{const f=!lastMe;lastMe=[p.coords.longitude,p.coords.latitude];ok(lastMe);if(f)near()},
      e=>{if(e.code==1){navigator.geolocation.clearWatch(watch);watch=null;no('Allow location for this page to see where you are')}else if(!lastMe)no('Looking for your location…')},{enableHighAccuracy:true,maximumAge:5000})}
};
}
