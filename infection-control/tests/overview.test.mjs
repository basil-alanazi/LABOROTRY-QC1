import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readOverview} from "../cloudflare/worker/overview.js";
import {createOverviewCache} from "../src/lib/overviewCache.js";
import {pageSlice,countBloodPdfs,activeSsiWindow,riyadhToday} from "../src/lib/overviewMetrics.js";
const today="2026-12-28",now=new Date("2026-12-27T22:00:00Z");
function database(){
 const sqlite=new DatabaseSync(":memory:");
 sqlite.exec(`
 CREATE TABLE hai_icu_surveillance(deleted INTEGER,current_status TEXT,patient_name TEXT);
 INSERT INTO hai_icu_surveillance VALUES(0,'admitted','PRIVATE PATIENT'),(1,'admitted','deleted'),(0,'discharged','left');
 CREATE TABLE hai_ssi_surveillance(deleted INTEGER,date_of_procedure TEXT,follow_up_duration INTEGER,patient_name TEXT);
 INSERT INTO hai_ssi_surveillance VALUES(0,'2026-12-01',30,'PRIVATE PATIENT'),(0,'2026-09-30',90,'active'),(0,'2026-11-01',30,'expired'),(0,'2026-12-29',30,'future'),(1,'2026-12-01',30,'deleted');
 CREATE TABLE ic_rounds(deleted INTEGER,result TEXT,status TEXT);
 INSERT INTO ic_rounds VALUES(0,'not_met','open'),(0,'not_met','closed'),(1,'not_met','open');
 CREATE TABLE employees(active INTEGER,employee_documents TEXT,name TEXT);
 INSERT INTO employees VALUES(1,'[{"doc_type":"blood_test","path":"private/file.pdf","name":"FILE.PDF"}]','PRIVATE STAFF'),(1,'[]','missing'),(1,'[{"doc_type":"vaccination","path":"p.pdf"}]','only vaccine'),(1,'["not-json",null,7]','bad objects'),(1,'invalid','bad json'),(1,'{"unexpected":1}','wrong shape'),(0,'[]','inactive');
 CREATE TABLE hh_observations(deleted INTEGER,date TEXT,compliant INTEGER,total_opportunities INTEGER);
 INSERT INTO hh_observations VALUES(0,'2026-12-28',9,10),(0,'2026-12-28',50,100),(1,'2026-12-28',1,1),(0,'2026-11-01',10,10);
 CREATE TABLE communicable_cases(deleted INTEGER,date TEXT,department TEXT,patient_name TEXT);
 INSERT INTO communicable_cases VALUES(0,'2026-12-28','ICU','PRIVATE PATIENT'),(0,'2026-12-27','','unknown'),(0,'2026-12-28','ICU','other'),(1,'2026-12-28','Ward','deleted');
 `);
 return {prepare(sql){let args=[];return {bind(...p){args=p;return this},run(){return {results:sqlite.prepare(sql).all(...args)}}}},async batch(stmts){return stmts.map(s=>s.run())}};
}
test("authorization checked before any query",async()=>{const denied={batch(){throw Error("must not query")},prepare(){throw Error("must not query")}};await assert.rejects(readOverview(denied,null,now),e=>e.code==="AUTH");await assert.rejects(readOverview(denied,{role:"staff"},now),e=>e.code==="FORBIDDEN");await assert.rejects(readOverview(denied,{role:"owner",mustChangePassword:true},now),e=>e.code==="FORBIDDEN")});
test("aggregate-only counts, weighted compliance and Riyadh dates",async()=>{const r=await readOverview(database(),{role:"owner"},now);assert.deepEqual(r.metrics,{icu:1,ssi:2,openFindings:1,missingBloodPdfs:5});assert.equal(r.period.today,today);assert.equal(r.handHygiene.opportunities,110);assert.equal(r.handHygiene.compliant,59);assert.equal(r.handHygiene.percent,53.6);assert.deepEqual(r.casesByDepartment,[{department:"ICU",count:2},{department:"Unspecified",count:1}]);assert.doesNotMatch(JSON.stringify(r),/PRIVATE|file\.pdf|patient_name|employee_documents/)});
test("session-bound memory cache expiry, refresh, logout and concurrent invalidation",async()=>{let t=0,calls=0;const c=createOverviewCache({ttl:30,now:()=>t}),f=async()=>({data:{n:++calls}});assert.equal((await c.load("a",f)).data.n,1);assert.equal((await c.load("a",f)).data.n,1);t=31;assert.equal((await c.load("a",f)).data.n,2);assert.equal((await c.load("b",f)).data.n,3);assert.equal(c.peek("a"),null);c.clear();assert.equal(c.peek("b"),null);assert.equal((await c.load("b",f)).data.n,4);assert.equal((await c.load("b",f,{force:true})).data.n,5);const p=c.load("b",()=>new Promise(r=>setTimeout(()=>r({data:{n:6}}),5)),{force:true});c.clear();assert.equal((await p).error.code,"STALE");assert.equal(c.peek("b"),null)});
test("25/50-row pagination preserves total and exact PDF classification",()=>{const r=Array.from({length:361},(_,i)=>i+1);assert.deepEqual(pageSlice(r,1).rows,r.slice(0,25));assert.equal(pageSlice(r,3).offset,50);assert.equal(pageSlice(r,99).number,15);assert.equal(pageSlice(r,99).rows.at(-1),361);assert.equal(countBloodPdfs([{doc_type:"blood_test",path:"file.PDF"}]),1);assert.equal(countBloodPdfs([{doc_type:"vaccination",path:"file.pdf"},{doc_type:"blood_test",path:"file.jpg"}]),0);assert.equal(activeSsiWindow("2026-09-30",90,today),true);assert.equal(riyadhToday(now),today)});
