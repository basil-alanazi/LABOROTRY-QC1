import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { fetchAllRows } from "../../lib/fetchAll";
import IcuMonthSheet from "../../components/hai/IcuMonthSheet";
import SsiMonthSheet from "../../components/hai/SsiMonthSheet";

// The monthly sheets on their own page, one tab per unit: ICU, NICU and
// SSI. Everything is worked out from the surveillance records.
export default function MonthlySheets() {
  const { config } = useAuth();
  const { t } = useLanguage();
  const [tab, setTab] = useState("icu");
  const [data, setData] = useState(null);

  useEffect(() => {
    (async () => {
      const all = (table) => fetchAllRows((from, to) => supabase.from(table).select("*").eq("deleted", false).range(from, to));
      const [icu, ssi] = await Promise.all([all("hai_icu_surveillance"), all("hai_ssi_surveillance")]);
      setData({ icu: icu.data ?? [], ssi: ssi.data ?? [] });
    })();
  }, []);

  const adult = config?.hai_icu_types_adult ?? [];
  const ped = config?.hai_icu_types_pediatric ?? [];
  const TABS = [
    ["icu", "ICU"],
    ["nicu", "NICU"],
    ["ssi", "SSI (Operations)"],
  ];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold text-slate-800">{t("Monthly Surveillance Sheets")}</h1>
        <p className="text-sm text-slate-500">{t("Pick a unit and a month — patients, patient days, device days, operations and SSI are worked out automatically from the surveillance records.")}</p>
      </div>
      <div className="flex w-fit rounded-lg border border-slate-200 p-0.5 text-sm">
        {TABS.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-md px-4 py-1.5 font-medium ${tab === k ? "bg-teal-600 text-white" : "text-slate-500"}`}>
            {t(l)}
          </button>
        ))}
      </div>
      {!data && <p className="p-8 text-center text-sm text-slate-400">{t("Loading...")}</p>}
      {data && tab === "icu" && <IcuMonthSheet key="icu" patients={data.icu.filter((p) => adult.includes(p.icu_type))} unitLabel="ICU" />}
      {data && tab === "nicu" && <IcuMonthSheet key="nicu" patients={data.icu.filter((p) => ped.includes(p.icu_type))} unitLabel="NICU" />}
      {data && tab === "ssi" && <SsiMonthSheet cases={data.ssi} />}
    </div>
  );
}
