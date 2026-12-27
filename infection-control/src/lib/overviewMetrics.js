export const riyadhToday = (now=new Date()) => new Date(now.getTime()+10800000).toISOString().slice(0,10);
export const addIsoDays = (iso,days) => new Date(Date.parse(iso+"T00:00:00Z")+days*86400000).toISOString().slice(0,10);
export function overviewPeriod(today=riyadhToday()){return {today,since:addIsoDays(today,-29),nextDay:addIsoDays(today,1)}}
export const countBloodPdfs = docs => Array.isArray(docs)? docs.filter(d=>d&&d.doc_type==="blood_test"&&typeof d.path==="string"&&d.path.trim()&&/\.pdf$/i.test(d.name||d.path)).length:0;
export function bloodFileMatches(emp,filter){const found=countBloodPdfs(emp.employee_documents)>0;return !filter||(filter==="uploaded"?found:filter==="missing"?!found:true)}
export function pageSlice(rows,page,pageSize=25){const pages=Math.max(1,Math.ceil(rows.length/pageSize));const number=Math.min(Math.max(1,page),pages);const offset=(number-1)*pageSize;return {rows:rows.slice(offset,offset+pageSize),number,pages,offset,total:rows.length}}
export function activeSsiWindow(date,duration,today){return !!date&&date<=today&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&addIsoDays(date,Number(duration)===90?90:30)>=today}
export function hhTrend(daily,period){
  return Array.from({length:5},(_,index)=>{
    const start=addIsoDays(period.since,index*7),end=addIsoDays(start,Math.min(7,30-index*7));
    const rows=daily.filter(r=>r.date>=start&&r.date<end),opportunities=rows.reduce((s,r)=>s+(Number(r.opportunities)||0),0),compliant=rows.reduce((s,r)=>s+(Number(r.compliant)||0),0);
    return {start,opportunities,compliant,percent:opportunities?Math.round(1000*compliant/opportunities)/10:null};
  });
}
