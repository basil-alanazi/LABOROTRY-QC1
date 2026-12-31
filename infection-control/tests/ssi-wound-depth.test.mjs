import test from "node:test";
import assert from "node:assert/strict";
import { DEPTHS, invalidDepthSlot, purulentPatch, woundDepthText, depthNeedsReview } from "../src/lib/ssiWoundDepth.js";
import { guardSsiDepthWrite } from "../cloudflare/worker/ssiWoundDepthGuard.js";
const no = {purulent_discharge:"NO"};
const legacy = {purulent_discharge:"YES"};
const unknown = {...legacy,purulent_wound_depth:"unknown"};
test("requires explicit new positive depth, all four choices including unknown",()=>{
  assert.equal(invalidDepthSlot([legacy],[no]),0);
  assert.equal(invalidDepthSlot([legacy],[]),0);
  for(const key of Object.keys(DEPTHS))assert.equal(invalidDepthSlot([{...legacy,purulent_wound_depth:key}],[no]),-1);
  assert.equal(invalidDepthSlot([{...legacy,purulent_wound_depth:"incorrect"}],[no]),0);
  assert.equal(invalidDepthSlot([legacy],[{...legacy,purulent_wound_depth:"deep"}]),0);
});
test("grandfathers unchanged legacy positives and no automatic classification",()=>{
  assert.equal(invalidDepthSlot([legacy],[legacy]),-1);
  assert.deepEqual(purulentPatch(no,"YES"),{purulent_discharge:"YES",purulent_wound_depth:""});
  assert.deepEqual(purulentPatch(unknown,"NO"),{purulent_discharge:"NO",purulent_wound_depth:""});
  assert.equal(woundDepthText(no),"");
  assert.match(woundDepthText(unknown),/clinical review required/);
  assert.match(woundDepthText(legacy),/Not previously documented/);
  assert.equal(depthNeedsReview(unknown),true);
  assert.equal(depthNeedsReview(legacy),true);
  assert.equal(depthNeedsReview({...legacy,purulent_wound_depth:"deep"}),false);
  assert.equal(depthNeedsReview(no),false);
  const caseInfo={ssi_detected:false,type_of_ssi:"",follow_ups:[unknown]};
  assert.equal(caseInfo.ssi_detected,false);
});
const query = (f) => ({table:"hai_ssi_surveillance",op:"update",payload:{follow_ups:[f]},filters:[["eq","id","synthetic"]]});
const db = (prior) => ({prepare(sql){assert.match(sql,/SELECT "follow_ups" FROM "hai_ssi_surveillance"/);return {bind(){return this;},async all(){return {results:[{follow_ups:JSON.stringify([prior])}]}}}}});
test("server denies new positive without depth, accepts unknown and legacy",async()=>{
  await assert.rejects(guardSsiDepthWrite(db(no),query(legacy)),e=>e.code==="PGRST102");
  await guardSsiDepthWrite(db(no),query(unknown));
  await guardSsiDepthWrite(db(legacy),query(legacy));
  await assert.rejects(guardSsiDepthWrite(db(no),{table:"hai_ssi_surveillance",op:"insert",payload:{follow_ups:[legacy]}}),e=>e.code==="PGRST102");
  await guardSsiDepthWrite(db(no),{table:"hai_ssi_surveillance",op:"insert",payload:{follow_ups:[unknown]}});
  await guardSsiDepthWrite({prepare(){throw Error("Should not read unrelated records");}},{table:"hai_ssi_surveillance",op:"update",payload:{comments:"synthetic"},filters:[["eq","id","synthetic"]]});
});
