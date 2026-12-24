// Aggregate the existing communicable-case register by its recorded date.
// No patient identity, attachment, or clinical isolation data is necessary.
export function monthBounds(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, m] = month.split("-").map(Number);
  if (year < 1900 || year >= 9999) return null;
  return { start: month + "-01", last: new Date(Date.UTC(year,m,0)).toISOString().slice(0,10), end: m === 12 ? (year + 1) + "-01-01" : year + "-" + String(m + 1).padStart(2, "0") + "-01" };
}

export function classifyDisease(row) {
  const raw = (String(row?.disease_name || "").trim().toLowerCase() === "other" ? row?.disease_other : row?.disease_name) || "";
  const name=String(raw).trim().replace(/\s+/g," ");
  const key=name.toLowerCase().replace(/[-_]/g," ");
  // Only aliases for well-defined named diseases. Do not infer TB site,
  // suspected/confirmed status or actual AIIR admission from the name.
  if (/^(?:mpox|monkey\s*pox|mpox \(monkeypox\)|monkeypox \(mpox\)|جدري القرود|جدري القردة)$/.test(key)) return {key:"mpox",name:"Mpox (Monkeypox)",ar:"جدري القرود",precautions:"contactDroplet"};
  if (/^(?:chicken\s*pox|varicella|chickenpox \(varicella\)|varicella \(chickenpox\)|جدري الماء|الجدري المائي)$/.test(key)) return {key:"varicella",name:"Chickenpox (Varicella)",ar:"الجدري المائي",precautions:"airborneContact"};
  if (/^(?:measles|rubeola|الحصبة)$/.test(key)) return {key:"measles",name:"Measles",ar:"الحصبة",precautions:"airborne"};
  if (/^(?:pulmonary tuberculosis|pulmonary tb|active pulmonary tuberculosis|active pulmonary tb|السل الرئوي)$/.test(key)) return {key:"pulmonary-tb",name:"Pulmonary TB",ar:"السل الرئوي",precautions:"airborneReview"};
  if (/^(?:tuberculosis \(tb\)|tuberculosis|tb|السل|الدرن)$/.test(key)) return {key:"tb",name:"Tuberculosis (TB)",ar:"السل (TB)",precautions:"reviewTb"};
  return {key:"other:"+key,name:name || "Unspecified disease",ar:name || "مرض غير محدد",precautions:"review"};
}
export function aggregateMonthlyCases(rows) {
  const map = new Map();
  for (const row of rows) {
    const item=classifyDisease(row);
    if (!map.has(item.key)) map.set(item.key,{...item,suspected:0,confirmed:0,other:0,total:0});
    const g=map.get(item.key);
    const status=String(row.status||"").toLowerCase();
    g[status==="suspected"||status==="confirmed"?status:"other"]++;
    g.total++;
  }
  return [...map.values()].sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name));
}
export function capacityMetrics({episodes,occupied,available}) {
  function num(v) { return v!=="" && v!=null && Number.isSafeInteger(Number(v)) && Number(v)>=0 ? Number(v):null; }
  const e=num(episodes),o=num(occupied),a=num(available);
  return {episodes:e,occupied:o,available:a,occupancy:o!==null&&a>0 ? o/a*100:null,invalid:o!==null&&a!==null&&o>a};
}

export function aggregateByDepartment(rows) {
  const map = new Map();
  for (const row of rows) {
    const name = String(row.department || "").trim().replace(/\s+/g, " ");
    const key = name.toLocaleLowerCase("en-US");
    if (!map.has(key)) map.set(key, {key, name: name || "Unspecified", suspected:0, confirmed:0, other:0, total:0, diseases:[]});
    const group = map.get(key);
    const status = String(row.status || "").toLowerCase();
    group[status === "suspected" || status === "confirmed" ? status : "other"]++;
    group.total++;
    group.diseases.push(row);
  }
  return [...map.values()].map(group => ({...group,diseases:aggregateMonthlyCases(group.diseases)})).sort((a,b)=>Number(!a.key)-Number(!b.key)||b.total-a.total||a.name.localeCompare(b.name));
}
