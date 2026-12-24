import {test} from "node:test";
import assert from "node:assert/strict";
import {aggregateByDepartment,aggregateMonthlyCases,monthBounds,capacityMetrics,classifyDisease} from "../src/pages/hai/monthlyIsolation.js";
test("month rollover and invalid date",()=>{assert.deepEqual(monthBounds("2026-12"),{start:"2026-12-01",last:"2026-12-31",end:"2027-01-01"});assert.equal(monthBounds("2026-13"),null)});
test("classified counts from explicit aliases, separate statuses, TB not inferred",()=>{
 const r=aggregateMonthlyCases([{disease_name:"Mpox",status:"suspected"},{disease_name:"Other",disease_other:"Monkey Pox",status:"confirmed"},{disease_name:"Chickenpox",status:"confirmed"},{disease_name:"Tuberculosis (TB)",status:"suspected"},{disease_name:"Other",disease_other:"Unusual",status:"unknown"}]);
 assert.equal(r.find(d=>d.key==="mpox").total,2); assert.equal(r.find(d=>d.key==="mpox").precautions,"contactDroplet"); assert.equal(r.find(d=>d.key==="varicella").precautions,"airborneContact");assert.equal(r.find(d=>d.key==="tb").precautions,"reviewTb");assert.equal(r.find(d=>d.name==="Unusual").other,1);
});
test("capacity separate from case counts and validates range",()=>{assert.equal(capacityMetrics({episodes:"3",occupied:"30",available:"60"}).occupancy,50);assert.equal(capacityMetrics({episodes:"",occupied:"",available:""}).occupancy,null); assert.equal(capacityMetrics({episodes:"",occupied:"61",available:"60"}).invalid,true);});

test("department breakdown preserves cases, statuses, and unknown departments",()=>{
 const rows=[{department:"ICU",disease_name:"Mpox",status:"suspected"},{department:" icu ",disease_name:"Chickenpox",status:"confirmed"},{department:"Female Ward",disease_name:"Mpox",status:"confirmed"},{department:null,disease_name:"Other",disease_other:"Unusual",status:"unknown"}];
 const result=aggregateByDepartment(rows);
 assert.equal(result.reduce((n,r)=>n+r.total,0),rows.length);
 assert.equal(result[0].key,"icu"); assert.equal(result[0].total,2); assert.equal(result[0].diseases.length,2); assert.equal(result[0].suspected,1); assert.equal(result[0].confirmed,1);
 assert.equal(result.at(-1).key,""); assert.equal(result.at(-1).other,1);
});
