import { ApiError } from "./query.js";
import { overviewPeriod, hhTrend, riyadhToday } from "../../src/lib/overviewMetrics.js";

// Only an active Owner/IC can access. Aggregate-only; no medical record,
// identifiable person, attachment path, filename, or individual test results.
export async function readOverview(db,session,now=new Date()){
  if(!session)throw new ApiError("Sign in required","AUTH");
  if(!["owner","ic"].includes(session.role)||session.mustChangePassword)throw new ApiError("Not allowed","FORBIDDEN");
  const period=overviewPeriod(riyadhToday(now)),{today,since,nextDay}=period;
  const [icu,ssi,findings,staff,hand,cases]=await db.batch([
    db.prepare("SELECT COUNT(*) AS n FROM hai_icu_surveillance WHERE deleted=0 AND current_status='admitted'"),
    db.prepare(`SELECT COUNT(*) AS n FROM hai_ssi_surveillance WHERE deleted=0 AND date_of_procedure<=?
        AND date(date_of_procedure,'+'||CASE WHEN follow_up_duration=90 THEN 90 ELSE 30 END||' days')>=?`).bind(today,today),
    db.prepare("SELECT COUNT(*) AS n FROM ic_rounds WHERE deleted=0 AND result='not_met' AND status='open'"),
    db.prepare(`SELECT COUNT(*) AS n FROM employees e WHERE active=1 AND NOT EXISTS(
      SELECT 1 FROM json_each(CASE WHEN json_valid(e.employee_documents) THEN CASE WHEN json_type(e.employee_documents)='array' THEN e.employee_documents ELSE '[]' END ELSE '[]' END) d
      WHERE json_extract(CASE WHEN d.type='object' THEN d.value ELSE '{}' END,'$.doc_type')='blood_test'
        AND length(trim(coalesce(json_extract(CASE WHEN d.type='object' THEN d.value ELSE '{}' END,'$.path'),'')))>0
        AND lower(coalesce(nullif(json_extract(CASE WHEN d.type='object' THEN d.value ELSE '{}' END,'$.name'),''),json_extract(CASE WHEN d.type='object' THEN d.value ELSE '{}' END,'$.path'),'')) LIKE '%.pdf'
    )`),
    db.prepare(`SELECT date,SUM(coalesce(compliant,0)) AS compliant,SUM(coalesce(total_opportunities,0)) AS opportunities FROM hh_observations WHERE deleted=0 AND date>=? AND date<? GROUP BY date ORDER BY date`).bind(since,nextDay),
    db.prepare(`SELECT coalesce(nullif(trim(department),''),'Unspecified') AS department,COUNT(*) AS count FROM communicable_cases WHERE deleted=0 AND date>=? AND date<? GROUP BY 1 ORDER BY count DESC,department ASC LIMIT 8`).bind(since,nextDay)
  ]);
  const n=r=>Number(r.results?.[0]?.n)||0,trend=hhTrend(hand.results??[],period);
  const total=trend.reduce((a,x)=>({compliant:a.compliant+x.compliant,opportunities:a.opportunities+x.opportunities}),{compliant:0,opportunities:0});
  return {period,generatedAt:now.toISOString(),metrics:{icu:n(icu),ssi:n(ssi),openFindings:n(findings),missingBloodPdfs:n(staff)},handHygiene:{...total,percent:total.opportunities?Math.round(1000*total.compliant/total.opportunities)/10:null,trend},casesByDepartment:(cases.results??[]).map(r=>({department:String(r.department),count:Number(r.count)||0}))};
}
