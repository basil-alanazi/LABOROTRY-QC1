-- Infection Control — Daily Ward Round & Surveillance schema.
-- Run this once in a NEW Supabase project's SQL Editor.

create extension if not exists pgcrypto;

-- Shared settings (simple username/password login lives in the users table).
create table if not exists app_config (
  id int primary key default 1,
  departments jsonb not null default '["ICU","NICU","Surgery","OB/GYN"]'::jsonb,
  hh_departments jsonb not null default '["ICU","Medical Ward","Surgical Ward","Emergency","Pediatric","NICU","OPD","OT","Labor & Delivery","Dialysis","Other"]'::jsonb,
  hh_observer_roles jsonb not null default '["Doctor","Nurse","Housekeeping","Lab Staff","Radiology"]'::jsonb,
  hh_department_observers jsonb not null default '{}'::jsonb, -- { "Lab": ["Lab Staff"], ... } — which roles show for each HH department; unlisted departments show all roles
  stock_departments jsonb not null default '["Cath Lab","OR Anesthesia","OR Nursing","DR","ICU","NICU","FW","MW","Endoscopy","IM 1 & 2","Cardiology","Pulmo","ENT 1 & 2","Dental 1 & 2","Ophthalmology","Neurology","Pedia OPD","Derma","OB & GYN","Ortho","Urology & ESWL","Surgery","Emergency Room"]'::jsonb,
  employee_departments jsonb not null default '["Nurse","Doctor","house keeping","Reception","INSURANCE","others","Security and Safety","Lab","pharmacy","radiology","Maintenance and laborers","HUMAN RESORCE","Medical maintenance","MEDICAL REPORTS","CSSD","IT","physiotherapy","store","Quality Head","Quality CO-ORDINATOR","Infection Control Head","infection control practitioner","HOSPITAL DIRECTOR","Medical Director","ROOM 44","ROOM 45","Social Specialist","Patient relation","PURCHASE Manager","store MANAGER","MARKETING MANAGER","CSSD HEAD","Dietary","Administration","Finance"]'::jsonb
);
insert into app_config (id) values (1) on conflict (id) do nothing;

-- Real per-person accounts, created by the owner from Settings. Every audit
-- action (created/resolved/deleted) is attributed to the account that did it.
-- Passwords are stored as a SHA-256 hash — nobody, not even the owner, can
-- read a password back; the owner can only reset it to the default (123456).
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  password_hash text not null,
  display_name text not null default '',
  role text not null default 'staff', -- 'owner' | 'ic' | 'staff'
  department text,                    -- optional home department for staff users
  can_manage_stock boolean not null default false, -- staff dept "in-charge": can add/remove items in their own department's stock catalog
  can_admin_stock boolean not null default false, -- staff account granted the full Owner/IC view of Stock Requests (every department), without broader admin access
  can_view_employee_health boolean not null default false, -- staff account granted access to only the Employee Health page (e.g. a doctor account), instead of the usual stock-only staff view
  can_view_nursing_rounds boolean not null default false, -- staff account granted access to only the Nursing Daily Rounds page
  can_view_quality_rounds boolean not null default false, -- staff account granted access to only the Quality Daily Rounds page
  active boolean not null default true,
  must_change_password boolean not null default true,
  created_by text,
  created_at timestamptz not null default now()
);
insert into users (username, password_hash, display_name, role, must_change_password)
values ('owner', encode(digest('owner123', 'sha256'), 'hex'), 'Owner', 'owner', true)
on conflict (username) do nothing;

-- One checklist type = one bundle (SSI / CAUTI / VAE / CLABSI), with its list of
-- bundle components and which departments audit against it.
create table if not exists checklist_types (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name_ar text not null,
  name_en text not null,
  items jsonb not null default '[]'::jsonb,        -- ["component 1", "component 2", ...]
  departments jsonb not null default '[]'::jsonb,   -- ["ICU","NICU",...] which wards use it
  fields jsonb not null default '["patient_name","mrn","age","diagnosis"]'::jsonb, -- which patient fields the entry form shows
  baseline text not null default '',                -- free-text reference field, reserved for future use
  active boolean not null default true,
  sort_order int not null default 0
);

-- One row = one patient audited on one date against one checklist.
create table if not exists ward_round_audits (
  id uuid primary key default gen_random_uuid(),
  date date not null default current_date,
  department text not null,
  checklist_type_id uuid references checklist_types(id),
  checklist_code text not null,
  checklist_name_ar text not null default '',
  patient_name text not null default '',
  mrn text not null default '',
  age text not null default '',
  diagnosis text not null default '',
  items jsonb not null default '[]'::jsonb,   -- [{"item":"...", "status":"MET|NOT MET|NA"}]
  met_count int not null default 0,
  applicable_count int not null default 0,
  not_met_count int not null default 0,
  compliance_pct numeric,
  comments text not null default '',
  action_status text not null default 'none',  -- none | open | resolved
  attachment_path text,               -- path inside the "ward-round-attachments" storage bucket
  attachment_name text,
  done_by text not null default '',
  resolved_by text,
  resolved_at timestamptz,
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  edited_by text,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists audit_log (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  entity text not null,
  description text not null,
  performed_by text not null,
  created_at timestamptz not null default now()
);

-- Hand Hygiene daily monitoring — a separate module from the Ward Round
-- audits above. One row = one observation of one observer's hand-hygiene
-- moments on one date/department (WHO 5-moments + glove use).
create table if not exists hh_observations (
  id uuid primary key default gen_random_uuid(),
  date date not null default current_date,
  department text not null,
  observer text not null default '',
  time_from time,                     -- visit start/end, expected 10-20 minutes
  time_to time,
  attachment_path text,               -- path inside the "hh-attachments" storage bucket
  attachment_name text,
  before_touching_patient smallint,   -- 1 = compliant, 0 = missed, null = not applicable
  before_clean_procedure smallint,
  after_body_fluid_risk smallint,
  after_touching_patient smallint,
  after_touching_surroundings smallint,
  wearing_glove smallint,
  missed smallint,                    -- opportunity occurred but no category above applies
  hand_wash smallint,
  hand_rub smallint,
  total_opportunities int not null default 0,
  compliant int not null default 0,
  compliance_pct numeric,
  done_by text not null default '',
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

alter table app_config enable row level security;
alter table users enable row level security;
alter table checklist_types enable row level security;
alter table ward_round_audits enable row level security;
alter table audit_log enable row level security;
alter table hh_observations enable row level security;

create policy "allow all app_config" on app_config for all using (true) with check (true);
create policy "allow all users" on users for all using (true) with check (true);
create policy "allow all checklist_types" on checklist_types for all using (true) with check (true);
create policy "allow all ward_round_audits" on ward_round_audits for all using (true) with check (true);
create policy "allow all audit_log" on audit_log for all using (true) with check (true);
create policy "allow all hh_observations" on hh_observations for all using (true) with check (true);

-- Public storage bucket for Hand Hygiene attachments (a photo or file
-- attached to an observation). Open access, matching this app's policy
-- convention everywhere else.
insert into storage.buckets (id, name, public)
values ('hh-attachments', 'hh-attachments', true)
on conflict (id) do nothing;

create policy "allow all read hh-attachments" on storage.objects for select using (bucket_id = 'hh-attachments');
create policy "allow all insert hh-attachments" on storage.objects for insert with check (bucket_id = 'hh-attachments');
create policy "allow all update hh-attachments" on storage.objects for update using (bucket_id = 'hh-attachments') with check (bucket_id = 'hh-attachments');
create policy "allow all delete hh-attachments" on storage.objects for delete using (bucket_id = 'hh-attachments');

-- Same, for Ward Round audit attachments.
insert into storage.buckets (id, name, public)
values ('ward-round-attachments', 'ward-round-attachments', true)
on conflict (id) do nothing;

create policy "allow all read ward-round-attachments" on storage.objects for select using (bucket_id = 'ward-round-attachments');
create policy "allow all insert ward-round-attachments" on storage.objects for insert with check (bucket_id = 'ward-round-attachments');
create policy "allow all update ward-round-attachments" on storage.objects for update using (bucket_id = 'ward-round-attachments') with check (bucket_id = 'ward-round-attachments');
create policy "allow all delete ward-round-attachments" on storage.objects for delete using (bucket_id = 'ward-round-attachments');

-- Seed the six checklist types from the hospital's paper/Excel Daily Ward Round
-- form. NOTE: a few bundle-component texts were cut off in the source file
-- (the sheet itself truncates around 60 characters) — finish the exact
-- official wording for those from Settings → checklist items before go-live.
insert into checklist_types (code, name_ar, name_en, items, departments, sort_order) values
('SSI', 'Surgical Site Infection (SSI)', 'Surgical Site Infection', '[
  "1. Antibiotic(s) was (were) given within one (1) hour before incision",
  "2. Prophylactic antibiotic(s) is (are) consistent with our guidelines",
  "3. Discontinuation of prophylactic antibiotic(s) within 24 hours",
  "4. Appropriate hair removal — Was hair at the incisional site removed appropriately",
  "5. Maintenance of pre/postoperative glucose control — Serum glucose target met",
  "6. Maintenance of pre/postoperative normothermia (for applicable procedures)",
  "7. Use appropriate antiseptic solution"
]'::jsonb, '["Surgery","OB/GYN"]'::jsonb, 1),

('CAUTI', 'Catheter-Associated UTI (CAUTI)', 'Catheter-Associated UTI', '[
  "1. Avoid unnecessary urinary catheters",
  "2. Insert using aseptic technique",
  "3. Hand hygiene before insertion of urinary catheter",
  "4. Use sterile equipment (gloves, drape, sponges, sterile solution)",
  "5. Use of smallest catheter size as possible",
  "6. Maintain catheters based on recommended guidelines",
  "7. Maintain a sterile, continuously closed drainage system",
  "8. Keep catheter properly secured to prevent movement",
  "9. Keep collection bag below the level of the bladder at all times",
  "10. Maintain unobstructed urine flow",
  "11. Empty collection bag regularly",
  "12. Routine hygiene (cleansing of the meatal surface)",
  "13. Collection of urine samples should follow aseptic technique",
  "14. Review urinary catheter necessity daily and remove promptly when no longer indicated"
]'::jsonb, '["ICU","Surgery","OB/GYN"]'::jsonb, 2),

('VAE_ICU', 'Ventilator-Associated Event — ICU (VAE)', 'Ventilator-Associated Event — ICU', '[
  "1. Elevation of the head of the bed to between 30 and 45 degrees",
  "2. Daily sedative interruption & daily assessment of readiness to extubate",
  "3. Peptic ulcer disease (PUD) prophylaxis",
  "4. Deep venous thrombosis (DVT) prophylaxis (unless contraindicated)",
  "5. Daily oral care with appropriate antiseptic solution"
]'::jsonb, '["ICU"]'::jsonb, 3),

('VAE_NICU', 'Ventilator-Associated Event — NICU (VAE)', 'Ventilator-Associated Event — NICU', '[
  "1. Hand hygiene",
  "2. Semi-recumbent position",
  "3. Mouth rinse with an appropriate solution",
  "4. Appropriate ventilator circuit care",
  "5. Daily assessment of readiness to extubate"
]'::jsonb, '["NICU"]'::jsonb, 4),

('CLABSI_ICU', 'Central Line-Associated Bloodstream Infection — ICU (CLABSI)', 'Central Line-Associated Bloodstream Infection — ICU', '[
  "1. Hand hygiene",
  "2. Maximal barrier precautions",
  "3. Cap",
  "4. Mask",
  "5. Sterile gloves",
  "6. Sterile gown",
  "7. Large sterile drape",
  "8. 2% chlorhexidine in alcohol for adults, pediatrics & neonates ≥2 months",
  "9. 2% aqueous chlorhexidine for neonates <2 weeks or <1500 g",
  "10. Subclavian vein for adults, femoral for pediatrics, and appropriate site for neonates",
  "11. Insertion compliance: compliant for the above (insertion bundle)",
  "12. Hand hygiene (maintenance)",
  "13. Daily assessment of catheter necessity with prompt removal",
  "14. Proper dressing choice (transparent semipermeable dressing)",
  "15. Proper frequency of dressing change",
  "16. Proper replacement of administration sets"
]'::jsonb, '["ICU"]'::jsonb, 5),

('CLABSI_NICU', 'Central Line-Associated Bloodstream Infection — NICU (CLABSI)', 'Central Line-Associated Bloodstream Infection — NICU', '[
  "1. Hand hygiene",
  "2. Maximal barrier precautions",
  "3. Cap",
  "4. Mask",
  "5. Sterile gloves",
  "6. Sterile gown",
  "7. Large sterile drape",
  "8. 2% chlorhexidine in alcohol for adults, pediatrics & neonates ≥2 months",
  "9. 2% aqueous chlorhexidine for neonates <2 weeks or <1500 g",
  "10. Subclavian vein for adults, femoral for pediatrics, and appropriate site for neonates",
  "11. Insertion compliance: compliant for the above (insertion bundle)",
  "12. Hand hygiene (maintenance)",
  "13. Daily assessment of catheter necessity with prompt removal",
  "14. Proper dressing choice (transparent semipermeable dressing)",
  "15. Proper frequency of dressing change",
  "16. Proper replacement of administration sets"
]'::jsonb, '["NICU"]'::jsonb, 6)
on conflict (code) do nothing;

-- Stock Requests — a separate module: other departments/clinics request
-- supplies (PPE, disinfectants, etc.) from Infection Control's own stock.
-- Ward Staff accounts are scoped to a single department here (their
-- users.department), so they only ever see/submit requests for their own
-- department; Owner/IC see and fulfill requests across all departments.
create table if not exists stock_items (
  id uuid primary key default gen_random_uuid(),
  department text not null default '',
  name text not null,
  unit text not null default 'unit',
  min_qty numeric not null default 0,
  max_qty numeric not null default 0,
  current_qty numeric not null default 0,
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists stock_requests (
  id uuid primary key default gen_random_uuid(),
  date date not null default current_date,
  department text not null,
  item_id uuid references stock_items(id),
  item_name text not null default '',
  unit text not null default '',
  quantity_requested numeric not null,
  quantity_issued numeric,
  status text not null default 'pending', -- pending | issued | partial | cancelled
  notes text not null default '',
  requested_by text not null default '',
  issued_by text,
  issued_at timestamptz,
  created_at timestamptz not null default now()
);

alter table stock_items enable row level security;
alter table stock_requests enable row level security;
create policy "allow all stock_items" on stock_items for all using (true) with check (true);
create policy "allow all stock_requests" on stock_requests for all using (true) with check (true);

-- Daily Stock Check: one row per date+item, with a checked flag + checker
-- name per shift (Morning/Evening/Night) — everyone (not just Owner/IC)
-- checks off each item in their own department's catalog, or types a name
-- once and marks every item in that department checked for a shift at once.
-- Each shift also carries an "issue" flag + short note, for an item that
-- couldn't be checked or was found empty/out of stock that shift.
create table if not exists stock_daily_checks (
  id uuid primary key default gen_random_uuid(),
  date date not null default current_date,
  item_id uuid not null references stock_items(id) on delete cascade,
  department text not null default '',
  item_name text not null default '',
  morning_checked boolean not null default false,
  morning_by text not null default '',
  morning_issue boolean not null default false,
  morning_issue_note text not null default '',
  evening_checked boolean not null default false,
  evening_by text not null default '',
  evening_issue boolean not null default false,
  evening_issue_note text not null default '',
  night_checked boolean not null default false,
  night_by text not null default '',
  night_issue boolean not null default false,
  night_issue_note text not null default '',
  created_at timestamptz not null default now(),
  unique (date, item_id)
);
alter table stock_daily_checks enable row level security;
create policy "allow all stock_daily_checks" on stock_daily_checks for all using (true) with check (true);

-- Employee Health / Clinic — mirrors the hospital's real Employee Clinic
-- tracking sheet: staff roster (incl. Kitchen Staff, who need extra
-- investigations/vaccines), an investigation + PPD (+ stool/urine for
-- kitchen staff) workflow status per employee, doctor-requested vaccines,
-- and per-dose vaccination logging with batch numbers. Owner/IC only; not
-- tied to login accounts since most staff being tracked won't have one.
create table if not exists employees (
  id uuid primary key default gen_random_uuid(),
  employee_no text not null default '',
  name text not null,
  department text not null,
  job_title text not null default '',
  file_no text not null default '',
  iqama_no text not null default '',
  date_of_birth date,
  phone text not null default '',
  is_kitchen_staff boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists health_item_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'vaccine', -- vaccine | screening
  recurrence_months int, -- null = one-time, otherwise repeats every N months
  dose_schedule jsonb not null default '[0]'::jsonb, -- month offsets from the 1st dose date, one per dose (e.g. [0,1,6])
  kitchen_only boolean not null default false, -- only offered/shown for employees marked Kitchen Staff
  active boolean not null default true,
  sort_order int not null default 0
);

create table if not exists employee_health_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid references employees(id) on delete cascade,
  item_type_id uuid references health_item_types(id),
  item_name text not null default '',
  dose_number int not null default 1,
  batch_no text not null default '',
  date_given date not null default current_date,
  result text not null default '',
  next_due_date date,
  notes text not null default '',
  recorded_by text not null default '',
  created_at timestamptz not null default now(),
  unique (employee_id, item_type_id, dose_number) -- one editable cell per employee+vaccine+dose, mirroring the source sheet
);

-- Doctor's request that an employee receive a given vaccine (a checkbox
-- in the source sheet) — separate from actually logging doses given.
create table if not exists employee_vaccine_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  item_type_id uuid not null references health_item_types(id) on delete cascade,
  requested_at timestamptz not null default now(),
  requested_by text not null default '',
  unique(employee_id, item_type_id)
);

-- One row per employee: investigation workflow status, PPD, and (kitchen
-- only) stool/urine test tracking.
create table if not exists employee_clinic_status (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null unique references employees(id) on delete cascade,
  investigation_status text not null default 'review_due', -- review_due | sample_not_given | review_done
  ppd_status text, -- done | refused
  ppd_result text not null default '', -- e.g. Negative / Positive, only meaningful when ppd_status = 'done'
  ppd_test_date date, -- "1st PPD" in the UI (2-step baseline)
  ppd_2nd_test_date date, -- "2nd PPD" in the UI (2-step baseline)
  ppd_next_due_date date,
  stool_urine_status text, -- done | refused
  stool_urine_test_date date,
  stool_urine_next_due_date date,
  icn_remarks text not null default '',
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);

alter table employees enable row level security;
alter table health_item_types enable row level security;
alter table employee_health_records enable row level security;
alter table employee_vaccine_requests enable row level security;
alter table employee_clinic_status enable row level security;
create policy "allow all employees" on employees for all using (true) with check (true);
create policy "allow all health_item_types" on health_item_types for all using (true) with check (true);
create policy "allow all employee_health_records" on employee_health_records for all using (true) with check (true);
create policy "allow all employee_vaccine_requests" on employee_vaccine_requests for all using (true) with check (true);
create policy "allow all employee_clinic_status" on employee_clinic_status for all using (true) with check (true);

insert into health_item_types (name, category, recurrence_months, dose_schedule, kitchen_only, sort_order) values
('Hepatitis B (series)', 'vaccine', null, '[0,1,6]', false, 1),
('MMR (Measles, Mumps, Rubella)', 'vaccine', null, '[0,1]', false, 2),
('Varicella (Chickenpox)', 'vaccine', null, '[0,1]', false, 3),
('Influenza (Annual)', 'vaccine', 12, '[0]', false, 4),
('Tetanus toxoid', 'vaccine', null, '[0]', false, 5),
('Meningococcal (Kitchen Staff)', 'vaccine', null, '[0]', true, 6),
('Typhoid (Kitchen Staff)', 'vaccine', null, '[0]', true, 7),
('Hepatitis A (Kitchen Staff)', 'vaccine', null, '[0,1,6]', true, 8)
on conflict do nothing;

-- Communicable / Suspected-Confirmed Cases — Owner/IC track patients
-- suspected or confirmed to have a reportable communicable disease,
-- with supporting attachments (a case normally needs 2; a case can be
-- flagged so the 2nd isn't required, and it still shows complete) and
-- the date it was reported to the health authority.
create table if not exists disease_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  active boolean not null default true,
  sort_order int not null default 0
);

create table if not exists communicable_cases (
  id uuid primary key default gen_random_uuid(),
  date date not null default current_date,
  patient_name text not null,
  rh_no text not null default '',
  department text,
  status text not null default 'suspected', -- suspected | confirmed
  disease_type_id uuid references disease_types(id),
  disease_name text not null default '',
  disease_other text not null default '',
  reported_at date,
  attachment1_path text,
  attachment1_name text,
  attachment2_path text,
  attachment2_name text,
  attachment2_not_required boolean not null default false,
  ipc_note text not null default '',
  done_by text not null default '',
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  edited_by text,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

alter table disease_types enable row level security;
alter table communicable_cases add column if not exists department text;
alter table communicable_cases enable row level security;
create policy "allow all disease_types" on disease_types for all using (true) with check (true);
create policy "allow all communicable_cases" on communicable_cases for all using (true) with check (true);

insert into disease_types (name, sort_order) values
('Tuberculosis (TB)', 1),
('Measles', 2),
('Meningitis', 3),
('COVID-19', 4),
('Influenza', 5),
('Chickenpox (Varicella)', 6),
('Mumps', 7),
('Pertussis (Whooping Cough)', 8),
('Hepatitis A', 9),
('Hepatitis B', 10),
('Other', 99)
on conflict do nothing;

-- Public storage bucket for case attachments.
insert into storage.buckets (id, name, public)
values ('case-attachments', 'case-attachments', true)
on conflict (id) do nothing;

create policy "allow all read case-attachments" on storage.objects for select using (bucket_id = 'case-attachments');
create policy "allow all insert case-attachments" on storage.objects for insert with check (bucket_id = 'case-attachments');
create policy "allow all update case-attachments" on storage.objects for update using (bucket_id = 'case-attachments') with check (bucket_id = 'case-attachments');
create policy "allow all delete case-attachments" on storage.objects for delete using (bucket_id = 'case-attachments');

-- Internal messaging: any account can message any other account (a simple
-- one-on-one chat, not tied to departments/roles like the rest of the app).
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  sender_username text not null,
  recipient_username text not null,
  body text not null default '',
  attachments jsonb not null default '[]'::jsonb, -- [{path, name}], images and documents alike
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists messages_recipient_idx on messages (recipient_username, read_at);
create index if not exists messages_sender_idx on messages (sender_username);

alter table messages enable row level security;
create policy "allow all messages" on messages for all using (true) with check (true);

insert into storage.buckets (id, name, public)
values ('message-attachments', 'message-attachments', true)
on conflict (id) do nothing;

create policy "allow all read message-attachments" on storage.objects for select using (bucket_id = 'message-attachments');
create policy "allow all insert message-attachments" on storage.objects for insert with check (bucket_id = 'message-attachments');
create policy "allow all update message-attachments" on storage.objects for update using (bucket_id = 'message-attachments') with check (bucket_id = 'message-attachments');
create policy "allow all delete message-attachments" on storage.objects for delete using (bucket_id = 'message-attachments');

-- Powers live delivery on the Messages page (new messages/read receipts
-- appear without a manual refresh).
alter publication supabase_realtime add table messages;

-- Daily IC Rounds: a simple daily MET/NOT MET check per department/unit
-- (separate from — and simpler than — the detailed per-patient Ward Round
-- bundles). A NOT MET round carries its own finding/corrective-action
-- tracking fields, mirroring the clinic's paper "Daily Infection Control
-- Rounds" sheet (round block + finding/attachment/corrective action/date
-- of discussion/open-close status).
alter table app_config add column if not exists ic_round_departments jsonb not null default '["Male Ward","Female Ward","ICU","NICU","Surgery","OB/GYN","Emergency","OPD"]'::jsonb;

create table if not exists ic_rounds (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  department text not null,
  result text not null default 'met', -- 'met' | 'not_met'
  finding text not null default '',
  attachments jsonb not null default '[]'::jsonb, -- [{ path, name }, ...] — a NOT MET round can carry more than one
  corrective_action text not null default '',
  date_of_discussion date,
  status text not null default 'open', -- 'open' | 'closed' — only meaningful when result = 'not_met'
  done_by text not null default '',
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

alter table ic_rounds enable row level security;
create policy "allow all ic_rounds" on ic_rounds for all using (true) with check (true);

insert into storage.buckets (id, name, public)
values ('ic-round-attachments', 'ic-round-attachments', true)
on conflict (id) do nothing;

create policy "allow all read ic-round-attachments" on storage.objects for select using (bucket_id = 'ic-round-attachments');
create policy "allow all insert ic-round-attachments" on storage.objects for insert with check (bucket_id = 'ic-round-attachments');
create policy "allow all update ic-round-attachments" on storage.objects for update using (bucket_id = 'ic-round-attachments') with check (bucket_id = 'ic-round-attachments');
create policy "allow all delete ic-round-attachments" on storage.objects for delete using (bucket_id = 'ic-round-attachments');

-- Nursing Daily Rounds and Quality Daily Rounds: same MET/NOT MET format
-- as Daily IC Rounds above, but each its own independent log, department
-- list, and storage bucket — restricted to whichever staff accounts are
-- granted access from Settings (can_view_nursing_rounds/can_view_quality_rounds).
alter table app_config add column if not exists nursing_round_departments jsonb not null default '[]'::jsonb;
alter table app_config add column if not exists quality_round_departments jsonb not null default '[]'::jsonb;

create table if not exists nursing_rounds (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  department text not null,
  result text not null default 'met', -- 'met' | 'not_met'
  finding text not null default '',
  attachments jsonb not null default '[]'::jsonb,
  corrective_action text not null default '',
  date_of_discussion date,
  status text not null default 'open', -- 'open' | 'closed'
  done_by text not null default '',
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
alter table nursing_rounds enable row level security;
create policy "allow all nursing_rounds" on nursing_rounds for all using (true) with check (true);

insert into storage.buckets (id, name, public)
values ('nursing-round-attachments', 'nursing-round-attachments', true)
on conflict (id) do nothing;

create policy "allow all read nursing-round-attachments" on storage.objects for select using (bucket_id = 'nursing-round-attachments');
create policy "allow all insert nursing-round-attachments" on storage.objects for insert with check (bucket_id = 'nursing-round-attachments');
create policy "allow all update nursing-round-attachments" on storage.objects for update using (bucket_id = 'nursing-round-attachments') with check (bucket_id = 'nursing-round-attachments');
create policy "allow all delete nursing-round-attachments" on storage.objects for delete using (bucket_id = 'nursing-round-attachments');

create table if not exists quality_rounds (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  department text not null,
  result text not null default 'met', -- 'met' | 'not_met'
  finding text not null default '',
  attachments jsonb not null default '[]'::jsonb,
  corrective_action text not null default '',
  date_of_discussion date,
  status text not null default 'open', -- 'open' | 'closed'
  done_by text not null default '',
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
alter table quality_rounds enable row level security;
create policy "allow all quality_rounds" on quality_rounds for all using (true) with check (true);

insert into storage.buckets (id, name, public)
values ('quality-round-attachments', 'quality-round-attachments', true)
on conflict (id) do nothing;

create policy "allow all read quality-round-attachments" on storage.objects for select using (bucket_id = 'quality-round-attachments');
create policy "allow all insert quality-round-attachments" on storage.objects for insert with check (bucket_id = 'quality-round-attachments');
create policy "allow all update quality-round-attachments" on storage.objects for update using (bucket_id = 'quality-round-attachments') with check (bucket_id = 'quality-round-attachments');
create policy "allow all delete quality-round-attachments" on storage.objects for delete using (bucket_id = 'quality-round-attachments');

-- Trackers: 4 independent renewal/expiry logs (municipality "Baladiya" work
-- license per employee, hospital policy 3-year renewal, culture/swab
-- submissions per area, and vendor/service agreement renewals). Every date
-- field is always freely editable by hand — any auto-filled default (e.g.
-- policy expiry = issue date + 3 years) is just a starting point, not a lock.
create table if not exists baladiya_licenses (
  id uuid primary key default gen_random_uuid(),
  employee_no text not null default '',
  name text not null,
  file_no text not null default '',
  department text not null default '',
  issue_date date,
  expiry_date date,
  attachment_path text,
  attachment_name text,
  attachments jsonb not null default '[]'::jsonb,
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists policy_tracker (
  id uuid primary key default gen_random_uuid(),
  policy_name text not null,
  policy_no text not null default '',
  issue_date date,
  revision_date date,
  expiry_date date,
  attachment_path text,
  attachment_name text,
  renewed boolean not null default false,
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists culture_tracker (
  id uuid primary key default gen_random_uuid(),
  item text not null,
  sent_on date,
  next_due date,
  attachment_path text,
  attachment_name text,
  attachments jsonb not null default '[]'::jsonb,
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists agreement_tracker (
  id uuid primary key default gen_random_uuid(),
  entity text not null,
  renewed_on date,
  next_due date,
  attachment_path text,
  attachment_name text,
  attachments jsonb not null default '[]'::jsonb,
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

alter table baladiya_licenses enable row level security;
alter table policy_tracker enable row level security;
alter table culture_tracker enable row level security;
alter table agreement_tracker enable row level security;
create policy "allow all baladiya_licenses" on baladiya_licenses for all using (true) with check (true);
create policy "allow all policy_tracker" on policy_tracker for all using (true) with check (true);
create policy "allow all culture_tracker" on culture_tracker for all using (true) with check (true);
create policy "allow all agreement_tracker" on agreement_tracker for all using (true) with check (true);

-- Culture/Agreement trackers pick from their own editable list (Settings),
-- same convention as every other module's department list. The license
-- tracker reuses the existing employee_departments list since its
-- "department" is a real employee attribute, not a tracker-specific one.
alter table app_config add column if not exists culture_tracker_items jsonb not null default '["Dental 1","Dental 2","Hospital 6 Month CS","Hospital 12 Month CS"]'::jsonb;
alter table app_config add column if not exists agreement_tracker_entities jsonb not null default '["SEPCO","Pest Control","Intra Department"]'::jsonb;

-- Baladiya License, Culture, and Agreement trackers support multiple
-- attachments per row (the old single attachment_path/attachment_name
-- columns stay for any already-set values, but new uploads go into
-- these arrays instead).
alter table baladiya_licenses add column if not exists attachments jsonb not null default '[]'::jsonb;
alter table culture_tracker add column if not exists attachments jsonb not null default '[]'::jsonb;
alter table agreement_tracker add column if not exists attachments jsonb not null default '[]'::jsonb;

insert into storage.buckets (id, name, public)
values ('tracker-attachments', 'tracker-attachments', true)
on conflict (id) do nothing;

create policy "allow all read tracker-attachments" on storage.objects for select using (bucket_id = 'tracker-attachments');
create policy "allow all insert tracker-attachments" on storage.objects for insert with check (bucket_id = 'tracker-attachments');
create policy "allow all update tracker-attachments" on storage.objects for update using (bucket_id = 'tracker-attachments') with check (bucket_id = 'tracker-attachments');
create policy "allow all delete tracker-attachments" on storage.objects for delete using (bucket_id = 'tracker-attachments');

-- HAI Surveillance (device-associated events): mirrors the hospital's
-- official "AICUs - NICUs" line list — one row per ICU/NICU patient,
-- tracking device dates (central line/urinary catheter/ventilator),
-- specimens, and which device-associated event(s) were detected
-- (CLABSI/CAUTI/VAE/Secondary BSI). Granted to Owner/IC plus whichever
-- staff accounts are flagged can_view_hai_surveillance from Settings —
-- additive (it doesn't replace their Stock Requests access).
alter table app_config add column if not exists hai_icu_types jsonb not null default '["Adult ICU","NICU","PICU"]'::jsonb;
alter table users add column if not exists can_view_hai_surveillance boolean not null default false;
-- Narrows what a can_view_hai_surveillance staff account sees within the
-- module to just one tab/unit: null = full access (all tabs), otherwise
-- 'adult_icu' | 'pediatric_icu' | 'ssi' locks the page to just that one.
alter table users add column if not exists hai_scope text;
-- OB/Delivery Surveillance stage-editing is normally one dedicated account
-- per stage (users.department = "OR"/"Delivery"/"Female Ward"), but one
-- account can instead be granted edit rights on several stages at once via
-- this comma-separated list, independent of its single `department` value
-- (which stays whatever Stock Requests etc. use it for).
alter table users add column if not exists ob_stages text;
-- Same idea for SSI Surveillance's own column groups (matching the official
-- sheet's color-coded ownership): 'DR' (patient/procedure info), 'OR' (risk
-- category index), 'DR_FW' (current status + date of discharge). The
-- post-discharge follow-up/specimen section stays open to any SSI-scoped
-- account, so it has no group of its own.
alter table users add column if not exists ssi_stages text;
-- Locks an SSI-scoped account to one doctor's own follow-up queue (e.g. one
-- account per OBG consultant): when set, the account only ever sees its
-- By Doctor tracker pre-filtered to this exact treating_doctor value —
-- never the unfiltered All Patients list, and never another doctor's
-- queue. Null/blank = unrestricted (sees every doctor, like today).
alter table users add column if not exists ssi_doctor text;

-- ICU/NICU Surveillance is split into two independent sub-tabs (Adult ICU
-- vs Pediatric/NICU), each its own patient list — not one combined table
-- with a type dropdown — so each unit's own types are configured separately.
alter table app_config add column if not exists hai_icu_types_adult jsonb not null default '["Adult ICU"]'::jsonb;
alter table app_config add column if not exists hai_icu_types_pediatric jsonb not null default '["NICU","PICU"]'::jsonb;

create table if not exists hai_icu_surveillance (
  id uuid primary key default gen_random_uuid(),
  month text not null default '',
  patient_name text not null,
  mrn text not null default '',
  age text not null default '',
  gender text not null default '',
  -- Patient identity — Infection Control's own fields, admin-only (Owner/IC); never shown or editable on department-scoped accounts
  date_of_birth date,
  national_id text not null default '',
  mobile text not null default '',
  nationality text not null default '',
  bed_no text not null default '',
  hospital_admission_date date,
  icu_type text not null default '',
  unit_admission_date date,
  admission_diagnosis text not null default '',
  central_line_insertion date,
  central_line_removed date,
  urinary_catheter_insertion date,
  urinary_catheter_removed date,
  ventilator_insertion date,
  ventilator_removed date,
  device_reinsertion_note text not null default '',
  signs_symptoms text not null default '',
  date_onset_symptoms date,
  specimens jsonb not null default '[]'::jsonb, -- [{ type, date_collected, date_result, organism, mdro }, ...]
  other_specimens text not null default '',
  hai_detected boolean not null default false,
  hai_event_types jsonb not null default '[]'::jsonb, -- ["CLABSI","CAUTI","VAE","Secondary BSI"]
  current_status text not null default 'admitted', -- admitted | discharged | transferred | referred | expired
  date_of_discharge date,
  comments text not null default '',
  updated_in_seha boolean not null default false, -- Owner/IC only; drives the row's green/amber/blue highlight below
  updated_in_seha_status text, -- which current_status this was ticked at; a later status change without re-ticking reads as "stale" (blue), not synced
  done_by text not null default '',
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
alter table hai_icu_surveillance enable row level security;
create policy "allow all hai_icu_surveillance" on hai_icu_surveillance for all using (true) with check (true);

-- Daily VAE (Ventilator-Associated Event) monitoring — mirrors the
-- "Adult/Ped VAE Monitoring" forms, one row per ventilator-day for a
-- patient. Always linked to its hai_icu_surveillance patient row (never
-- a separate copy of their info), so patient name/unit/status shown here
-- always reflect that row live, and Adult vs Ped is read from the
-- linked patient's icu_type rather than stored twice.
create table if not exists hai_vae_monitoring (
  id uuid primary key default gen_random_uuid(),
  icu_surveillance_id uuid not null references hai_icu_surveillance(id) on delete cascade,
  date date not null default current_date,
  mv_day int not null default 1,
  daily_min_peep numeric,
  daily_min_fio2 numeric,
  daily_min_map numeric, -- Pediatric (NICU) form only: Daily Minimum MAP
  ped_vae boolean not null default false, -- Pediatric (NICU) form only: Ped VAE Yes/No
  vac boolean not null default false,
  temp_abnormal boolean not null default false, -- Temp <36°C or >38°C
  wbc_abnormal boolean not null default false,  -- WBC <=4,000 or >=12,000
  new_antimicrobial boolean not null default false,
  qad int, -- Qualifying Antimicrobial Days
  ivac boolean not null default false,
  positive_culture boolean not null default false,
  purulent_resp_secretions boolean not null default false,
  pvap boolean not null default false,
  date_of_event date, -- superseded by the three stage-specific columns below; kept for old rows
  vac_date_of_event date,
  ivac_date_of_event date,
  pvap_date_of_event date,
  updated_in_seha boolean not null default false, -- Owner/IC only
  recorded_by text not null default '',
  created_at timestamptz not null default now(),
  unique (icu_surveillance_id, date)
);
alter table hai_vae_monitoring enable row level security;
create policy "allow all hai_vae_monitoring" on hai_vae_monitoring for all using (true) with check (true);

-- SSI (Surgical Site Infection) Surveillance — same HAI Surveillance
-- module, third tab. One row per surgical patient: procedure info,
-- ASA/wound-class/surgery-duration risk index, PATOS, any number of
-- post-discharge follow-ups (Type/Date/Signs/Wound status, mirroring
-- the official sheet's 1st/2nd/3rd Follow Up blocks but open-ended
-- instead of capped at 3), and specimens, consistent with the same
-- jsonb-array convention used by hai_icu_surveillance.
create table if not exists hai_ssi_surveillance (
  id uuid primary key default gen_random_uuid(),
  month text not null default '',
  patient_name text not null,
  mrn text not null default '',
  unit text not null default '',
  age text not null default '',
  gender text not null default '',
  -- Patient identity — Infection Control's own fields, admin-only (Owner/IC); never shown or editable on department-scoped accounts
  date_of_birth date,
  national_id text not null default '',
  mobile text not null default '',
  nationality text not null default '',
  admission_diagnosis text not null default '',
  treating_doctor text not null default '',
  surgical_procedure_type text not null default '',
  date_of_procedure date,
  elective_emergency text not null default 'elective', -- elective | emergency
  asa_score text not null default '',
  wound_class text not null default '',
  duration_of_surgery text not null default '',
  patos boolean not null default false, -- pre-existing infection/abscess at time of surgery
  follow_up_duration int not null default 30, -- 30 | 90 days
  -- [{ type, date, fever, pain_tenderness, redness, swelling, purulent_discharge, wound_dehiscence, surgical_site_swab_sent, wound_status }, ...]
  -- fever/pain_tenderness/redness/swelling/purulent_discharge/wound_dehiscence are "" | "YES" | "NO"; surgical_site_swab_sent is "" | "N/A" | "Yes" | "No"
  follow_ups jsonb not null default '[]'::jsonb,
  specimens jsonb not null default '[]'::jsonb, -- [{ type, date_collected, organism, mdro }, ...]
  other_specimens text not null default '',
  ssi_detected boolean not null default false,
  type_of_ssi text not null default '',
  current_status text not null default 'admitted', -- admitted | discharged | transferred | referred | expired
  date_of_discharge date,
  comments text not null default '',
  updated_in_seha boolean not null default false, -- Owner/IC only — never editable by DR/OR/DR&FW accounts
  updated_in_seha_status text, -- which current_status this was ticked at; a later status change without re-ticking reads as "stale" (blue), not synced
  -- Column-group edit permissions (Settings → User Accounts, ssi_stages): DR -> OR -> DR&FW,
  -- each locked until the previous group is marked complete, mirroring OB/Delivery's stage gating.
  dr_completed_by text,
  dr_completed_at timestamptz,
  or_completed_by text,
  or_completed_at timestamptz,
  dr_fw_completed_by text,
  dr_fw_completed_at timestamptz,
  done_by text not null default '',
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
alter table hai_ssi_surveillance enable row level security;
create policy "allow all hai_ssi_surveillance" on hai_ssi_surveillance for all using (true) with check (true);

-- ICU/NICU and SSI Surveillance each show a "Month" column matching the
-- official sheet (free text, e.g. "November").
alter table hai_icu_surveillance add column if not exists month text not null default '';
alter table hai_ssi_surveillance add column if not exists month text not null default '';

-- OB/Delivery Surveillance — a 4th HAI Surveillance tab, independent of
-- the ICU/NICU and SSI tabs above. One row per maternity patient, moving
-- through a fixed 3-stage pipeline (OR -> Delivery -> Female Ward): each
-- stage's own dedicated staff account (users.department = 'OR' |
-- 'Delivery' | 'Female Ward') fills in only its own section, which opens
-- up once the previous stage is marked complete — the previous stage's
-- fields stay visible (never hidden/cleared) once a later stage opens.
create table if not exists hai_ob_surveillance (
  id uuid primary key default gen_random_uuid(),
  patient_name text not null,
  mrn text not null default '',
  -- Patient identity — Infection Control's own fields, admin-only (Owner/IC); never shown or editable on department-scoped accounts
  date_of_birth date,
  national_id text not null default '',
  mobile text not null default '',
  nationality text not null default '',
  age text not null default '',
  admission_diagnosis text not null default '',
  -- Stage 1: OR
  date_of_procedure date,
  surgical_procedure_type text not null default '',
  asa_score text not null default '',
  wound_class text not null default '',
  duration_of_surgery text not null default '',
  or_notes text not null default '',
  or_completed_by text,
  or_completed_at timestamptz,
  -- Stage 2: Delivery (opens once Stage 1 is complete)
  delivery_date date,
  delivery_notes text not null default '',
  delivery_signs_symptoms text not null default '',
  delivery_completed_by text,
  delivery_completed_at timestamptz,
  -- Stage 3: Female Ward (opens once Stage 2 is complete)
  fw_date date,
  fw_notes text not null default '',
  fw_wound_status text not null default '',
  fw_signs_symptoms text not null default '',
  specimens jsonb not null default '[]'::jsonb, -- [{ type, date_collected, organism, mdro }, ...]
  ssi_detected boolean not null default false,
  type_of_ssi text not null default '',
  fw_completed_by text,
  fw_completed_at timestamptz,
  current_status text not null default 'admitted', -- admitted | discharged | transferred | referred | expired
  comments text not null default '',
  updated_in_seha boolean not null default false, -- Owner/IC only; drives the row's green/amber/blue highlight, same as ICU/NICU and SSI
  updated_in_seha_status text, -- which current_status this was ticked at; a later status change without re-ticking reads as "stale" (blue), not synced
  done_by text not null default '',
  deleted boolean not null default false,
  deleted_by text,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
alter table hai_ob_surveillance enable row level security;
create policy "allow all hai_ob_surveillance" on hai_ob_surveillance for all using (true) with check (true);
