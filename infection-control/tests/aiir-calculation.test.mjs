import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateAiir } from "../src/pages/hai/aiirCalculation.js";
const rows = (cases, durations) => cases.map((n,i) => ({year:2020+i,cases:n,duration:durations[i]}));
test("MOH worked example: averages, then round up", () => {
  const r = calculateAiir(rows([250,200,300],[5,6,8]));
  assert.equal(r.caseAverage,250); assert.equal(r.losAverage,19/3); assert.equal(r.required,5);
});
test("total days are divided by matching cases, not interpreted as LOS", () => {
  const r = calculateAiir(rows([250,200,300],[1250,1200,2400]).map(r=>({...r,losCases:r.cases})),"total");
  assert.equal(r.losAverage,19/3); assert.equal(r.required,5);
});
test("exact integer not increased, no early rounding", () => {
  assert.equal(calculateAiir(rows([365,365,365],[1,1,1])).required,1);
  assert.equal(calculateAiir(rows([100,200,100],[3,3,3])).required,2);
});
test("missing, invalid and nonconsecutive input rejected", () => {
  assert.equal(calculateAiir(rows([1,2,""],[2,3,4])),null);
  assert.equal(calculateAiir(rows([1,2,3],[2,"",4])),null);
  assert.equal(calculateAiir(rows([1,2,3],[2,-1,4])),null);
  assert.equal(calculateAiir(rows([1.5,2,3],[2,3,4])),null);
  const r = rows([1,2,3],[2,3,4]); r[2].year=2021;
  assert.equal(calculateAiir(r),null);
});
test("zero years flagged, inconsistent days rejected", () => {
  assert.equal(calculateAiir(rows([0,0,0],[0,0,0])).required,0);
  assert.equal(calculateAiir(rows([0,2,3],[0,2,3])).zeroCaseYear,true);
  assert.equal(calculateAiir(rows([0,2,3],[1,2,3])),null);
});

test("LOS cohort may be a subset of overall cases", () => {
  const r=calculateAiir(rows([250,200,300],[500,600,800]).map(r=>({...r,losCases:100})),"total");
  assert.equal(r.losAverage,19/3); assert.equal(r.required,5);
  assert.equal(calculateAiir(rows([250,200,300],[500,600,800]),"total"),null);
});
