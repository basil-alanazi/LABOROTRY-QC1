import test from "node:test";
import assert from "node:assert/strict";
import {GROUPS,GROUP_COUNTS,HISTORICAL,calculate,scoreRow,stats,weightsValid,validateVisit,freshVisit,suggestedDepartments} from "../src/pages/mock-ica/model.js";
import {assertMockIcaAccess,handleMockIca} from "../cloudflare/worker/mockIca.js";
import {TABLES} from "../cloudflare/worker/schema.js";
const criteria=Object.keys(GROUPS).map((g,i)=>({code:g+".1",title:"Synthetic test criterion "+i,page:i+1,methods:["D","SI"]}));
const graded=(s="2")=>({score:s,allowed:["0","1","2","NA"],verified:true,evidence:[{method:"D",area:"IPC",reference:"synthetic document"},{method:"SI",area:"IPC",reference:"synthetic observation"}]});
const full=Object.fromEntries(criteria.map(c=>[c.code,graded()]));
test("strict facility completeness, N/A separately, unknown weights no score",()=>{
 assert.equal(calculate(criteria,{},HISTORICAL).total,null);
 assert.equal(calculate(criteria,full,null).total,null);
 assert.equal(calculate(criteria,full,HISTORICAL).total,100);
 const partial={...full,"A-1.1":{score:"pending"}};assert.equal(calculate(criteria,partial,HISTORICAL).total,null);
 const na={...full,"A-1.1":{score:"NA",reason:"synthetic reason",allowed:["NA"]}};
 assert.equal(calculate(criteria,na,HISTORICAL).total,100);
 assert.equal(calculate(criteria,na,HISTORICAL).domains.A.appliedElementWeight,85);
 assert.equal(stats(criteria,na).na,1);
 assert.equal(scoreRow(criteria[0],{score:"NA",reason:""}).state,"invalid");
 assert.equal(scoreRow(criteria[0],{...graded(),allowed:["0","2"],score:"1"}).state,"invalid");
 assert.equal(scoreRow(criteria[0],{...graded(),evidence:[]}).state,"invalid");
 assert.equal(weightsValid({...HISTORICAL,domains:{...HISTORICAL.domains,A:21}}),false);
});
test("historical element weights applied before facility weights, no whole-domain N/A score",()=>{
 const low={...full,"A-1.1":graded("0")};assert.equal(calculate(criteria,low,HISTORICAL).total,97);
 const allNA={...full};for(const c of criteria.filter(c=>c.code.startsWith("D-")))allNA[c.code]={score:"NA",reason:"synthetic reason"};
 assert.equal(calculate(criteria,allNA,HISTORICAL).total,null);
});
test("department and staff educational assessment not mathematically used in facility score",()=>{
 const v=freshVisit("synthetic","2027-01-01");v.department={"Laundry":{"E-3.1":graded("2")}};v.staff=[{sample:"S-001",area:"Laundry",role:"Laundry worker",code:"E-3.1",question:"Synthetic demonstration",result:"correct",notes:"No personal data"}];assert.equal(calculate(criteria,v.facility,HISTORICAL).total,null);assert.equal(suggestedDepartments({code:"E-3.1"}).includes("Laundry"),true);assert.equal(validateVisit(v,{criteria}),v);
 v.staff[0].sample="Named Employee";assert.throws(()=>validateVisit(v,{criteria}),/anonymous/);
});
test("unauthorized access denied before databases, mock data excluded from generic query schema",async()=>{
 const noDb={prepare(){throw Error("DB touched before gate");}};
 for(const [session,code] of [[null,"AUTH"],[{role:"staff",flags:{icRounds:true}},"FORBIDDEN"],[{role:"owner",mustChangePassword:true},"FORBIDDEN"]]){
  for(const method of ["GET","POST"])await assert.rejects(handleMockIca(new Request("https://synthetic.test/api/mock-ica/visits",{method}),{DB:noDb},session,new URL("https://synthetic.test/api/mock-ica/visits")),e=>e.code===code);
 }
 assert.doesNotThrow(()=>assertMockIcaAccess({role:"owner"}));assert.doesNotThrow(()=>assertMockIcaAccess({role:"ic"}));
 assert.equal(TABLES.mock_ica_catalogs,undefined);assert.equal(TABLES.mock_ica_revisions,undefined);assert.equal(TABLES.mock_ica_revision_chunks,undefined);
 await assert.rejects(handleMockIca(new Request("https://synthetic.test/api/mock-ica/catalogs",{method:"POST"}),{DB:noDb},{role:"ic"},new URL("https://synthetic.test/api/mock-ica/catalogs")),e=>e.code==="FORBIDDEN");
});
test("authenticated private catalog and immutable visit revisions with additive SQLite migration",async()=>{
 const {DatabaseSync}=await import("node:sqlite");const {readFileSync}=await import("node:fs");const sqlite=new DatabaseSync(":memory:");sqlite.exec(readFileSync(new URL("../cloudflare/migrations/0004_mock_ica.sql",import.meta.url),"utf8"));
 const DB={async batch(stmts){sqlite.exec("BEGIN");try{const out=[];for(const s of stmts)out.push(await s.run());sqlite.exec("COMMIT");return out;}catch(e){sqlite.exec("ROLLBACK");throw e;}},prepare(sql){const st=sqlite.prepare(sql);let args=[];return {bind(...a){args=a;return this;},async run(){return st.run(...args);},async all(){return {results:st.all(...args)};},async first(){return st.get(...args)||null;}};}};
 const owner={role:"owner",u:"SYNTHETIC_OWNER"},ic={role:"ic",u:"SYNTHETIC_IC"};
 const api=async(path,body,session=owner)=>{const url=new URL("https://synthetic.test/api/mock-ica/"+path);const req=new Request(url,{method:body?"POST":"GET",...(body?{headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{})});const res=await handleMockIca(req,{DB},session,url);assert.match(res.headers.get("cache-control"),/no-store/);return (await res.json()).data;};
 const catalog={version:"ICA-2027",criteria:Object.entries(GROUP_COUNTS).flatMap(([g,n])=>Array.from({length:n},(_,i)=>({code:g+"."+(i+1),page:i+1,title:"Synthetic criterion "+(i+1),methods:["D"]})))};
 const imported=await api("catalogs",catalog);assert.match(imported.id,/^[0-9a-f]{64}$/);
 assert.equal((await api("catalogs")).length,1);assert.equal((await api("catalogs/"+imported.id,null,ic)).criteria.length,392);
 const body=freshVisit("Synthetic mock","2027-01-01");body.facility["A-1.1"]={score:"2",verified:true,evidence:[{method:"D",area:"IPC",reference:"Synthetic evidence"}]};
 const saved=await api("visits",{catalog_id:imported.id,body},ic);assert.equal(saved.revision,1);
 const revised=await api("visits",{...saved,body:{...body,title:"Synthetic revised"}},owner);assert.equal(revised.revision,2);
 await assert.rejects(api("visits",{...saved,body},ic),/changed by another auditor/);
 assert.equal((await api("visits/"+saved.visit_id)).body.title,"Synthetic revised");
 assert.equal((await api("visits/"+saved.visit_id+"/1")).body.title,"Synthetic mock");assert.equal((await api("visits/"+saved.visit_id)).history.length,2);
 assert.equal((await api("visits"))[0].revision,2);
 const larger={...body,title:"Synthetic larger full-hospital revision",notes:"𐐀".repeat(350000)};
 const third=await api("visits",{...revised,body:larger},owner);assert.equal(third.revision,3);assert.equal((await api("visits/"+saved.visit_id)).body.notes,larger.notes);assert.ok(sqlite.prepare("SELECT count(*) n FROM mock_ica_revision_chunks WHERE revision=3").get().n>1);sqlite.close();
});

test("realistic synthetic HK / OR / IPC visit retains evidence, staff prompt and historical reference without auto-score",()=>{
 const cs=[{code:"E-6.1",title:"Synthetic housekeeping check",methods:["D","O","SI"]},{code:"D-3.1",title:"Synthetic OR check",methods:["D","O"]},{code:"A-1.1",title:"Synthetic IPC check",methods:["D","SI"]}];
 const v=freshVisit("Synthetic cross-unit inspection","2027-01-02");const entry=(c,area,score)=>({score,verified:true,evidence:c.methods.map(method=>({method,area,reference:"SYNTHETIC evidence"}))});
 v.department.Housekeeping={"E-6.1":entry(cs[0],"Housekeeping","2")};v.department.OR={"D-3.1":entry(cs[1],"OR","1")};v.department.IPC={"A-1.1":entry(cs[2],"IPC","2")};
 v.staff.push({sample:"S-HK-01",area:"Housekeeping",role:"Housekeeper",code:"E-6.1",question:"Synthetic staff demonstration",origin:"teaching",result:"correct",notes:"Training"});
 assert.equal(calculate(cs,v.facility,HISTORICAL).overall.assessed,0);
 v.facility["E-6.1"]={...entry(cs[0],"Housekeeping","1"),priorReference:"Synthetic historical finding ID",priorComparison:"Related but revised wording; independent current reassessment",finding:"Synthetic gap",action:"Mock retraining",responsible:"HK supervisor"};
 v.facility["E-6.1"].evidence.push({method:"D",area:"IPC",reference:"Synthetic IPC cross-unit review"});
 assert.equal(validateVisit(v,{criteria:cs}),v);assert.equal(calculate(cs,v.facility,HISTORICAL).overall.assessed,1);assert.equal(calculate(cs,v.facility,HISTORICAL).total,null);
 v.facility["E-6.1"].priorComparison="";assert.throws(()=>validateVisit(v,{criteria:cs}),/semantic comparison/);v.facility["E-6.1"].priorComparison="Verified semantic comparison";
 v.facility["E-6.1"].evidence=v.facility["E-6.1"].evidence.filter(e=>e.method!=="SI");assert.throws(()=>validateVisit(v,{criteria:cs}),/Evidence/);
});
