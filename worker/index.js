// Bus relay (Cloudflare Worker). Keeps the MTA Bus Time key secret and lets the map read bus data.
// Needs one secret, MTA_BUS_KEY. Optional variable ALLOWED_ORIGIN, such as https://yourname.github.io
const BT='https://bustime.mta.info/api';
const one=x=>Array.isArray(x)?x[0]:x;
const secs=t=>t?Math.floor(Date.parse(t)/1000):0;
const get=async(url,ttl)=>{const r=await fetch(url,{cf:{cacheTtl:ttl,cacheEverything:true}});if(!r.ok)throw Error('MTA answered '+r.status);return r};
const journeys=(j,kind,list)=>(one(j.Siri?.ServiceDelivery?.[kind])?.[list]||[]).map(x=>x.MonitoredVehicleJourney).filter(Boolean);
const when=c=>secs(c?.ExpectedArrivalTime||c?.ExpectedDepartureTime||c?.AimedArrivalTime);

export default{async fetch(req,env){
  const u=new URL(req.url),head={'access-control-allow-origin':env.ALLOWED_ORIGIN||'*','cache-control':'no-store'};
  const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{...head,'content-type':'application/json'}});
  if(req.method!='GET')return json({error:'GET only'},405);
  if(!env.MTA_BUS_KEY)return json({error:'MTA_BUS_KEY is not set'},500);
  const key=encodeURIComponent(env.MTA_BUS_KEY);
  try{
    if(u.pathname=='/positions'){const r=await get('https://gtfsrt.prod.obanyc.com/vehiclePositions?key='+key,15);
      return new Response(r.body,{headers:{...head,'content-type':'text/plain'}})} // text/plain so it is sent compressed
    if(u.pathname=='/bus'){const id=u.searchParams.get('id')||'';if(!/^[\w ]+_\d+$/.test(id))return json({error:'bad id'},400);
      const j=await(await get(`${BT}/siri/vehicle-monitoring.json?key=${key}&version=2&VehicleMonitoringDetailLevel=calls&VehicleRef=${encodeURIComponent(id.split('_').pop())}`,15)).json();
      const m=journeys(j,'VehicleMonitoringDelivery','VehicleActivity')[0];if(!m)return json({dest:'',calls:[]});
      const all=[m.MonitoredCall,...(m.OnwardCalls?.OnwardCall||[])].filter(c=>c&&when(c)),seen=new Set();
      return json({dest:one(m.DestinationName)||'',calls:all.filter(c=>!seen.has(c.StopPointRef)&&seen.add(c.StopPointRef)).map(c=>({stop:c.StopPointRef,name:one(c.StopPointName)||'',arr:when(c)}))})}
    if(u.pathname=='/near'){const la=+u.searchParams.get('lat'),lo=+u.searchParams.get('lon');if(!(la>40&&la<41.5&&lo>-75&&lo<-73))return json([]);
      const s=await(await get(`${BT}/where/stops-for-location.json?key=${key}&lat=${la}&lon=${lo}&radius=500`,3600)).json();
      const d=p=>Math.hypot((p.lat-la)*111,(p.lon-lo)*84);
      const stops=(s.data?.stops||s.data?.list||[]).sort((a,b)=>d(a)-d(b)).slice(0,10);
      const lists=await Promise.all(stops.map(async p=>{try{
        const j=await(await get(`${BT}/siri/stop-monitoring.json?key=${key}&version=2&MonitoringRef=${encodeURIComponent(p.id)}&MaximumStopVisits=12`,20)).json();
        return journeys(j,'StopMonitoringDelivery','MonitoredStopVisit').filter(m=>when(m.MonitoredCall)).map(m=>({bus:m.VehicleRef,dest:one(m.DestinationName)||'',stop:p.id,name:p.name,ll:[p.lon,p.lat],arr:when(m.MonitoredCall)}))}catch{return[]}}));
      return json(lists.flat())}
    return json({error:'not found'},404)
  }catch(e){return json({error:String(e.message||e).replaceAll(key,'***')},502)}
}};
