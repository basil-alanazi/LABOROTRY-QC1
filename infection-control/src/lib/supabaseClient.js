import { createClient } from "@supabase/supabase-js";
import { createMockClient } from "./mockDb";
import * as seed from "./mockSeed";
import { createCloudflareClient } from "./cfClient";

// VITE_BACKEND=cloudflare builds the site for the Cloudflare Worker + D1
// backend (see cloudflare/README.md); anything else keeps Supabase.
const useCloudflare = import.meta.env.VITE_BACKEND === "cloudflare";
const useMock = import.meta.env.VITE_BACKEND === "mock";

// Defaults to the project's live Supabase instance; override with your own
// via VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY (see .env.example) if you're
// running this against a different Supabase project.
const url = import.meta.env.VITE_SUPABASE_URL || "https://wkevrfndgfuuyiwfllak.supabase.co";
const key =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndrZXZyZm5kZ2Z1dXlpd2ZsbGFrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcyMjE2NzksImV4cCI6MjEwMjc5NzY3OX0.aoKTxBZxf8ptXHh0r2S2NWeTVyh8p1jCl8chrjKFQQQ";

// If you intentionally want the offline preview instead, unset both env
// vars AND remove the defaults above. Nothing in preview mode persists.
export const supabase = useCloudflare
  ? createCloudflareClient()
  : !useMock && url && key
    ? createClient(url, key)
    : createMockClient({
        app_config: [seed.app_config],
        stock_items: seed.stock_items,
        stock_requests: seed.stock_requests,
        stock_daily_checks: seed.stock_daily_checks,
        health_item_types: seed.health_item_types,
        employees: seed.employees,
        employee_health_records: seed.employee_health_records,
        employee_vaccine_requests: seed.employee_vaccine_requests,
        employee_clinic_status: seed.employee_clinic_status,
        disease_types: seed.disease_types,
        communicable_cases: seed.communicable_cases,
        users: seed.users,
        messages: seed.messages,
        notes: seed.notes,
        ipc_calendar_tasks: seed.ipc_calendar_tasks,
        ic_rounds: seed.ic_rounds,
        nursing_rounds: seed.nursing_rounds,
        quality_rounds: seed.quality_rounds,
        baladiya_licenses: seed.baladiya_licenses,
        policy_tracker: seed.policy_tracker,
        culture_tracker: seed.culture_tracker,
        agreement_tracker: seed.agreement_tracker,
        ica_standards_tracker: seed.ica_standards_tracker,
        cbahi_standards_tracker: seed.cbahi_standards_tracker,
        hai_icu_surveillance: seed.hai_icu_surveillance,
        hai_vae_monitoring: seed.hai_vae_monitoring,
        hai_ssi_surveillance: seed.hai_ssi_surveillance,
        hai_ob_surveillance: seed.hai_ob_surveillance,
        hh_observations: seed.hh_observations,
        employee_nsi_followups: seed.employee_nsi_followups,
        hai_monthly_indicators: seed.hai_monthly_indicators,
        hai_care_bundle_forms: seed.hai_care_bundle_forms,
        employee_refusal_forms: seed.employee_refusal_forms,
        employee_acceptance_forms: seed.employee_acceptance_forms ?? [],
        quality_policy_tracker: seed.quality_policy_tracker,
        ic_test_sets: seed.ic_test_sets,
        ic_test_questions: seed.ic_test_questions,
        ic_test_access: seed.ic_test_access,
        ic_test_attempts: seed.ic_test_attempts,
      });
