/* Mock audit only. The 2027 scoring tool/weights have not been verified. */
export const DOMAINS={A:"Leadership and IPC program",B:"Standard and transmission-based precautions",C:"Surveillance and prevention",D:"Specialized services",E:"Support services",F:"Reprocessing"};
export const GROUPS={"A-1":"Leadership support","A-2":"IPC team","A-3":"IPC committee","A-4":"IPC program","A-5":"Annual plan","A-6":"Policies","A-7":"Education and competency","B-1":"Hand hygiene","B-2":"PPE","B-3":"Isolation","B-4":"Aseptic technique and injections","B-5":"Single use","B-6":"Respiratory protection","B-7":"Occupational health","C-1":"Outbreak response","C-2":"Emerging diseases","C-3":"Antimicrobial stewardship","C-4":"HAI surveillance","C-5":"Care bundles","D-1":"Hemodialysis","D-2":"Sterile pharmacy preparation","D-3":"Operating room","D-4":"Laboratory","D-5":"Dental","E-1":"Stores","E-2":"Dietary","E-3":"Laundry","E-4":"Mortuary","E-5":"Construction","E-6":"Environmental cleaning","E-7":"Disinfectants","E-8":"Waste","F-1":"CSSD","F-2":"Endoscopy"};
export const GROUP_COUNTS={"A-1":4,"A-2":8,"A-3":6,"A-4":3,"A-5":4,"A-6":3,"A-7":7,"B-1":8,"B-2":4,"B-3":23,"B-4":18,"B-5":1,"B-6":12,"B-7":14,"C-1":10,"C-2":4,"C-3":8,"C-4":12,"C-5":35,"D-1":22,"D-2":9,"D-3":13,"D-4":12,"D-5":15,"E-1":7,"E-2":16,"E-3":9,"E-4":7,"E-5":4,"E-6":17,"E-7":2,"E-8":14,"F-1":43,"F-2":18};
export const DEPTS=["IPC","Leadership / Quality","Employee Health","Nursing / Male Ward","Nursing / Female Ward","ICU / CCU","PICU","NICU","ER / Triage","OPD","OR","Labor & Delivery","Dental","Laboratory","Radiology","Pharmacy","Hemodialysis","CSSD","Endoscopy","Housekeeping","Laundry","Dietary","Medical Stores","Mortuary","Engineering / Maintenance","Waste Management","Reception / Transport","Cath Lab","OR Anesthesia","Internal Medicine 1 & 2","Cardiology","Pulmonology","ENT 1 & 2","Dental 1 & 2","Ophthalmology","Neurology","Pediatric OPD","Dermatology","OB & GYN OPD","Orthopedics","Urology & ESWL","Surgery OPD","Physiotherapy"];
export const ROLES=["IPC practitioner","Department head","Physician","Nurse","Housekeeper","Laundry worker","CSSD technician","Endoscopy technician","Lab technician","Pharmacist","Dietary worker","Dental staff","Radiology technician","Maintenance worker","Reception / transport","Medical storekeeper","Waste handler","Anesthesiologist","Surgeon","Midwife","Respiratory therapist","Physiotherapist","Security / reception","Biomedical engineer","Mortuary attendant","Quality officer"];
export const METHODS={D:"Document review",O:"Observation",SI:"Staff interview / demonstration",PF:"Personnel file",MR:"Medical record (de-identified reference only)"};
export const HISTORICAL={domains:{A:20,B:15,C:20,D:15,E:10,F:20},elements:{A:[15,15,15,15,10,15,15],B:[15,15,20,15,10,15,10],C:[25,10,15,20,30],D:[30,15,30,15,10],E:[10,15,10,10,15,15,10,15],F:[70,30]}};
const clinical=[...DEPTS.slice(3,17),...DEPTS.slice(27)];
const everyone=DEPTS.filter(x=>x!=="Leadership / Quality");
const spec={"D-1":["Hemodialysis"],"D-2":["Pharmacy"],"D-3":["OR","Labor & Delivery","OR Anesthesia","Cath Lab"],"D-4":["Laboratory"],"D-5":["Dental","Dental 1 & 2"],"E-1":["Medical Stores","Pharmacy"],"E-2":["Dietary"],"E-3":["Laundry"],"E-4":["Mortuary"],"E-5":["Engineering / Maintenance","IPC"],"E-6":["Housekeeping","Engineering / Maintenance",...clinical],"E-7":["Housekeeping","CSSD","Laundry","Medical Stores",...clinical],"E-8":["Waste Management","Housekeeping","Laundry",...clinical],"F-1":["CSSD","OR","Dental","Dental 1 & 2","Labor & Delivery","Cath Lab"],"F-2":["Endoscopy","OR"]};
export const group=c=>c.code.split(".")[0];
export function suggestedDepartments(c){
 const g=group(c);
 if(spec[g])return [...new Set(["IPC",...spec[g].filter(x=>DEPTS.includes(x))])];
 if(g==="B-7")return ["IPC","Employee Health","Leadership / Quality"];
 if(g.startsWith("A-"))return ["IPC","Leadership / Quality",...(g==="A-7"?everyone:[])].filter((x,i,a)=>a.indexOf(x)===i);
 if(g==="C-3")return ["IPC","Pharmacy","Laboratory",...clinical].filter((x,i,a)=>a.indexOf(x)===i);
 if(g==="C-4"||g==="C-5")return ["IPC",...clinical];
 if(g.startsWith("C-"))return ["IPC","Leadership / Quality","ER / Triage","Laboratory",...clinical].filter((x,i,a)=>a.indexOf(x)===i);
 return everyone;
}
export const statusLabel={"0":"0 · Not met","1":"1 · Partially met","2":"2 · Met","NA":"N/A · justified","pending":"Pending"};
export function validateCatalog(cat){
 if(!cat||cat.version!=="ICA-2027"||!Array.isArray(cat.criteria)||cat.criteria.length!==392)throw Error("Expected 392 coded ICA-2027 criteria");
 const seen=new Set();
 for(const c of cat.criteria){
  if(!/^[A-F]-[1-8]\.\d+[a-z]?$/i.test(c.code)||!GROUPS[group(c)]||seen.has(c.code)||typeof c.title!=="string"||!c.title.trim()||c.title.length>2500||!Number.isInteger(c.page)||c.page<1||c.page>680||!Array.isArray(c.methods)||!c.methods.length||c.methods.some(m=>!METHODS[m]))throw Error("Invalid/duplicate criterion: "+c.code);
  if(c.allowedScores!==undefined&&(!Array.isArray(c.allowedScores)||!c.allowedScores.length||c.allowedScores.some(x=>!["0","1","2","NA"].includes(x))||typeof c.scoreSource!=="string"||!c.scoreSource.trim()))throw Error("Invalid catalog grade configuration: "+c.code);
  if(c.prompts!==undefined&&(!Array.isArray(c.prompts)||c.prompts.length>20||c.prompts.some(x=>!x||typeof x.text!=="string"||!x.text.trim()||x.text.length>1800||!["manual","teaching"].includes(x.origin)||!Number.isInteger(x.page))))throw Error("Invalid prompts: "+c.code);
  seen.add(c.code);
 }
 for(const [g,n] of Object.entries(GROUP_COUNTS))if(cat.criteria.filter(c=>group(c)===g).length!==n)throw Error("Unexpected criterion count for "+g+" (expected "+n+")");
 return cat;
}
export function scoreRow(c,record){
 const s=record?.score??"pending";
 const allowed=record?.allowed||c.allowedScores||["0","1","2","NA"];
 if(s==="pending")return {state:"pending"};
 if(!allowed.includes(s))return {state:"invalid"};
 if(s==="NA")return record?.reason?.trim()?{state:"na"}:{state:"invalid"};
 if(!["0","1","2"].includes(s)||record?.verified!==true||!c.methods.every(m=>record?.evidence?.some(e=>e.reference?.trim()&&e.area?.trim()&&e.method===m)))return {state:"invalid"};
 return {state:"assessed",value:Number(s)};
}
export function stats(criteria,records={}){
 let assessed=0,na=0,pending=0,invalid=0,sum=0;
 for(const c of criteria){const r=scoreRow(c,records[c.code]);if(r.state==="assessed"){assessed++;sum+=r.value;}else if(r.state==="na")na++;else if(r.state==="invalid")invalid++;else pending++;}
 return {total:criteria.length,assessed,na,pending,invalid,sum,coverage:criteria.length?(assessed+na)/criteria.length*100:0,raw:assessed&&!pending&&!invalid?sum/(2*assessed)*100:null};
}
export function weightsValid(w){
 if(!w||!w.domains||!w.elements)return false;
 const sum=x=>x.reduce((a,b)=>a+b,0);
 const positive=x=>typeof x==="number"&&Number.isFinite(x)&&x>0;
 return Object.keys(DOMAINS).every(d=>positive(w.domains[d])&&Array.isArray(w.elements[d])&&w.elements[d].length===HISTORICAL.elements[d].length&&w.elements[d].every(positive)&&Math.abs(sum(w.elements[d])-100)<1e-6)&&Math.abs(sum(Object.keys(DOMAINS).map(d=>w.domains[d]))-100)<1e-6;
}
export function calculate(criteria,records={},weights=null){
 const overall=stats(criteria,records); const domainResults={};
 for(const d of Object.keys(DOMAINS)){const subset=criteria.filter(c=>c.code.startsWith(d+"-"));const all=stats(subset,records);const es=Object.keys(GROUPS).filter(g=>g.startsWith(d+"-")).map((g,i)=>({group:g,...stats(subset.filter(c=>group(c)===g),records),weight:weights?.elements?.[d]?.[i]??null}));
 let possible=0,weighted=0;
 if(weightsValid(weights)&&!all.pending&&!all.invalid&&all.assessed){for(const e of es){if(e.raw!==null){possible+=e.weight;weighted+=e.raw*e.weight;}}}
 domainResults[d]={...all,elements:es,weighted:possible?weighted/possible:null,weight:weights?.domains?.[d]??null,appliedElementWeight:possible||null};}
 let total=null;
 // Do not invent a score when a whole domain is N/A; official handling unknown.
 if(weightsValid(weights)&&!overall.pending&&!overall.invalid&&Object.values(domainResults).every(d=>d.weighted!==null))total=Object.values(domainResults).reduce((n,d)=>n+d.weighted*d.weight/100,0);
 return {overall,domains:domainResults,total};
}
export function freshVisit(title,date){return {title,date,facility:{},department:{},staff:[],extraPrompts:[],applicability:{},weightMode:"none",customWeights:null,notes:""};}
export function validateVisit(v,cat){
 if(!v||typeof v.title!=="string"||!v.title.trim()||v.title.length>160||!/^\d{4}-\d{2}-\d{2}$/.test(v.date)||!["none","historical","custom"].includes(v.weightMode)||!v.facility||!v.department||!v.applicability||!Array.isArray(v.staff)||!Array.isArray(v.extraPrompts)||v.staff.length>600||v.extraPrompts.length>200)throw Error("Invalid visit");
 if(Object.keys(v).some(k=>!["title","date","facility","department","staff","extraPrompts","applicability","weightMode","customWeights","weightSource","notes"].includes(k)))throw Error("Unknown visit field");
 const codes=new Map(cat.criteria.map(c=>[c.code,c])); const row=(code,r)=>{
  const c=codes.get(code);if(!c||!r||!["pending","0","1","2","NA"].includes(r.score)||!Array.isArray(r.evidence)||r.evidence.length>30||r.evidence.some(e=>!c.methods.includes(e.method)||!DEPTS.includes(e.area)||typeof e.reference!=="string"||e.reference.length>600))throw Error("Invalid assessment "+code);
  if(r.allowed&&(!Array.isArray(r.allowed)||!r.allowed.length||r.allowed.some(s=>!["0","1","2","NA"].includes(s))))throw Error("Invalid provisional score options "+code);
  if(Object.keys(r).some(k=>!["score","reason","evidence","verified","allowed","finding","action","responsible","due","priorReference","priorComparison"].includes(k)))throw Error("Unknown assessment field");
  if(["reason","finding","action","responsible","due","priorReference","priorComparison"].some(k=>r[k]!=null&&(typeof r[k]!=="string"||r[k].length>1000)))throw Error("Invalid assessment note");
  if(r.priorReference?.trim()&&!r.priorComparison?.trim())throw Error("Document semantic comparison for prior finding linkage: "+code);
  if(r.score!=="pending"&&["pending","invalid"].includes(scoreRow(c,r).state))throw Error("Evidence/verification or N/A justification required: "+code);
 };
 Object.entries(v.facility).forEach(([code,r])=>row(code,r));
 for(const [d,rs] of Object.entries(v.department)){if(!DEPTS.includes(d)||!rs||typeof rs!=="object")throw Error("Unknown department");Object.entries(rs).forEach(([code,r])=>row(code,r));}
 for(const [d,rs] of Object.entries(v.applicability)){if(!DEPTS.includes(d)||!rs||typeof rs!=="object")throw Error("Unknown applicability area");for(const [code,state] of Object.entries(rs))if(!codes.has(code)||typeof state!=="boolean")throw Error("Unknown applicability criterion");}
 for(const s of v.staff){if(!s||!/^S-[A-Z0-9-]{1,20}$/.test(s.sample)||!DEPTS.includes(s.area)||!ROLES.includes(s.role)||!codes.has(s.code)||!["correct","partial","needs coaching","pending"].includes(s.result)||typeof s.question!=="string"||s.question.length>1800||typeof s.notes!=="string"||s.notes.length>800||!["manual","teaching"].includes(s.origin||"teaching")||(s.origin==="manual"&&(!Number.isInteger(s.page)||s.page<1||s.page>680)))throw Error("Invalid staff sample (use anonymous S-code only)");}
 for(const p of v.extraPrompts){if(!p||!codes.has(p.code)||!DEPTS.includes(p.area)||!ROLES.includes(p.role)||typeof p.text!=="string"||!p.text.trim()||p.text.length>1800)throw Error("Invalid local teaching prompt");}
 if(v.weightMode==="custom"&&(!weightsValid(v.customWeights)||typeof v.weightSource!=="string"||!v.weightSource.trim()))throw Error("Custom weight source and valid weights required");
 return v;
}
