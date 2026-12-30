# Mock ICA 2027 (private, internal, provisional)
  
The new /mock-ica page is deliberately separate from /ica-visits and existing ICA tables.
It is available only to active Owner / IC accounts with existing valid sessions.
Private criteria/interview excerpts are imported by the Owner via JSON dry-run validation.
No catalog or real facility findings are committed to this public source repository.

## Deployment prerequisites (not applied by this feature)
1. Review the branch and tests. Back up the approved D1 environment before any migration.
2. Apply the additive `cloudflare/migrations/0004_mock_ica.sql` to a dedicated staging database only; check Worker authentication against synthetic accounts.
3. Build using `VITE_BACKEND=cloudflare`; deployment workflow currently runs on main, not this branch. Do not merge, migrate production or deploy until explicitly authorized.
4. Owner opens /mock-ica, selects approved private JSON and reviews dry run: 392 distinct criteria across 34 elements, no supplementary criteria. Confirm import. Catalog is immutable/content-addressed.
5. Create a mock visit and save revision. Large full-hospital snapshots are split into bounded D1 rows and saved atomically. No deletion; optimistic conflicts require reload. Historic revisions are read-only. Review report and training results in the audit team only.
  
## Scoring
A manual grade requires evidence for all prescribed methods, checked verification and applicable grade options. N/A separately requires written justification. Unassessed/invalid never counts as 0 or N/A.
Department applicability suggestions are local; explicit inclusion/exclusion never changes facility scoring. Staff samples are anonymous and educational; never included in facility arithmetic.
Original 2027 official weights and per-criterion choices are not verified. Default weighted score is hidden. Historical 2026 domain/element weights can be selected for a provisional simulation; all-N/A elements are excluded and remaining element weights renormalized. Whole-domain N/A has no facility score because its official handling is unverified. Custom weights require a recorded source and valid 100% totals; still provisional until independently validated. Display historical official result 69.82% separately.
Catalog import can contain per-criterion allowedScores with scoreSource, otherwise local provisional choices are offered and can be restricted in a visit. Interview excerpts are anchored to nearest preceding criterion and may be shared/continued; verify the complete printed page before grading.

Do not enter patient names, MRN, staff names or directly identifiable data. Evidence records use approved internal references and anonymized sample notes only. No file upload or public link. The Worker routes are private/no-store, independent of the generic database query schema, and authenticate before DB lookup. Staff/anonymous requests rejected. No automatic closure or modification of previous ICA findings.

## Test
`node --test tests/mock-ica.test.mjs` (Node 22+ for sqlite test)
`VITE_BACKEND=cloudflare npm run build`
`VITE_BACKEND=mock npm run dev` for isolated synthetic preview (no production calls, ephemeral demo data; import private catalog manually). Existing mock seed accounts are synthetic only.
