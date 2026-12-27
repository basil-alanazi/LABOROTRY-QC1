// A short-lived in-memory aggregate cache only; never persist medical records,
// document contents or tokens. API and medical-files HTTP responses are no-store.
export function createOverviewCache({ttl=30000,now=Date.now}={}){
  let entry=null,pending=null,revision=0;
  function clear(){revision++;entry=null;pending=null}
  function peek(key){return entry?.key===key&&now()-entry.at<ttl?entry.data:null}
  async function load(key,fetcher,{force=false}={}){
    if(!key)return {data:null,error:{message:"Sign in required"}};
    if(entry?.key!==key&&pending?.key!==key)clear();
    const cached=peek(key);
    if(!force&&cached)return {data:cached,error:null};
    if(pending?.key===key)return pending.promise;
    const generation=revision;
    const promise=Promise.resolve().then(fetcher).then(result=>{
      if(revision!==generation)return {data:null,error:{message:"Refresh required",code:"STALE"}};
      if(result?.data&&!result.error)entry={key,data:result.data,at:now()};else entry=null;
      return result;
    }).catch(err=>{if(revision===generation)entry=null;return {data:null,error:{message:err.message||"Could not load overview"}}}).finally(()=>{if(pending?.promise===promise)pending=null});
    pending={key,promise};return promise;
  }
  return {clear,peek,load};
}
export const overviewCache=createOverviewCache();
let channel=null;
if(typeof window!=="undefined"){
  try {channel=new BroadcastChannel("ipc-overview-invalidate");channel.addEventListener("message",()=>invalidateOverview(false))}catch{}
  window.addEventListener("storage",e=>{if(e.key===null||["ic_cf_token","ic_session"].includes(e.key))invalidateOverview(false)});
}
export function invalidateOverview(broadcast=true){
  overviewCache.clear();
  if(typeof window!=="undefined")window.dispatchEvent(new Event("ipc-overview-invalidated"));
  if(broadcast)channel?.postMessage("invalidate");
}
