import { lazy, Suspense } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./lib/auth.jsx";
import { LanguageProvider } from "./lib/i18n.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import Layout from "./components/layout/Layout.jsx";
import Login from "./pages/Login.jsx";

// Code-split every page behind login: each one downloads only when its
// route is first visited, instead of all 15 pages (plus xlsx/jspdf) loading
// up front on every login.
const Dashboard = lazy(() => import("./pages/Dashboard.jsx"));
const Settings = lazy(() => import("./pages/Settings.jsx"));
const Profile = lazy(() => import("./pages/Profile.jsx"));
const Messages = lazy(() => import("./pages/Messages.jsx"));
const Notes = lazy(() => import("./pages/Notes.jsx"));
const IpcCalendar = lazy(() => import("./pages/IpcCalendar.jsx"));
const StockRequests = lazy(() => import("./pages/stock/StockRequests.jsx"));
const EmployeeHealth = lazy(() => import("./pages/health/EmployeeHealth.jsx"));
const EmployeeProfile = lazy(() => import("./pages/health/EmployeeProfile.jsx"));
const TakeIcTest = lazy(() => import("./pages/ic-test/TakeIcTest.jsx"));
const StartIcTest = lazy(() => import("./pages/ic-test/StartIcTest.jsx"));
const IcKnowledgeTest = lazy(() => import("./pages/ic-test/IcKnowledgeTest.jsx"));
const VaccinationStock = lazy(() => import("./pages/stock/VaccinationStock.jsx"));
const Antibiogram = lazy(() => import("./pages/Antibiogram.jsx"));
const Memos = lazy(() => import("./pages/Memos.jsx"));
const Lectures = lazy(() => import("./pages/lectures/Lectures.jsx"));
const LectureAttend = lazy(() => import("./pages/lectures/LectureAttend.jsx"));
const IcTeamRecords = lazy(() => import("./pages/ic-team/IcTeamRecords.jsx"));
const DutyRoster = lazy(() => import("./pages/ic-team/DutyRoster.jsx"));
const MaterialRequests = lazy(() => import("./pages/ic-team/MaterialRequests.jsx"));
const CommunicableCases = lazy(() => import("./pages/cases/CommunicableCases.jsx"));
const ICRounds = lazy(() => import("./pages/ic-rounds/ICRounds.jsx"));
const HandHygiene = lazy(() => import("./pages/hand-hygiene/HandHygiene.jsx"));
const StaffAssessment = lazy(() => import("./pages/staff-assessment/StaffAssessment.jsx"));
const NursingRounds = lazy(() => import("./pages/nursing-rounds/NursingRounds.jsx"));
const QualityRounds = lazy(() => import("./pages/quality-rounds/QualityRounds.jsx"));
const Trackers = lazy(() => import("./pages/trackers/Trackers.jsx"));
const HaiSurveillance = lazy(() => import("./pages/hai/HaiSurveillance.jsx"));
const SsiCharts = lazy(() => import("./pages/hai/SsiCharts.jsx"));
const MonthlyIndicators = lazy(() => import("./pages/hai/MonthlyIndicators.jsx"));
const HaiReport = lazy(() => import("./pages/hai/HaiReport.jsx"));
const AiirCalculator = lazy(() => import("./pages/hai/AiirCalculator.jsx"));
const MonthlyIsolation = lazy(() => import("./pages/hai/MonthlyIsolation.jsx"));
const MockIca = lazy(() => import("./pages/mock-ica/MockIca.jsx"));
const IcaVisits = lazy(() => import("./pages/ic-team/IcaVisits.jsx"));
const WardDevices = lazy(() => import("./pages/hai/WardDevices.jsx"));
const MonthlySheets = lazy(() => import("./pages/hai/MonthlySheets.jsx"));
const CareBundles = lazy(() => import("./pages/hai/CareBundles.jsx"));

function RouteLoading() {
  return (
    <div className="flex h-[60vh] items-center justify-center text-sm text-slate-400">
      Loading…
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
    <AuthProvider>
      <Suspense fallback={<RouteLoading />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          path="/"
          element={
            <ProtectedRoute adminOnly>
              <Navigate to="/dashboard" replace />
            </ProtectedRoute>
          }
        />
        <Route path="/dashboard" element={<ProtectedRoute adminOnly><Layout><Dashboard /></Layout></ProtectedRoute>} />
        <Route
          path="/settings"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <Settings />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/stock"
          element={
            <ProtectedRoute hideForRestrictedAccounts>
              <Layout>
                <StockRequests />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/vaccination-stock"
          element={
            <ProtectedRoute hideForRestrictedAccounts>
              <Layout>
                <VaccinationStock />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/employee-health"
          element={
            <ProtectedRoute employeeHealthOnly>
              <Layout>
                <EmployeeHealth />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route path="/employee-profile/:employeeId" element={<EmployeeProfile />} />
        <Route path="/employee-test/:employeeId" element={<TakeIcTest />} />
        <Route path="/ic-test-start/:department" element={<StartIcTest />} />
        <Route path="/lecture/:lectureId" element={<LectureAttend />} />
        <Route
          path="/ic-knowledge-test"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <IcKnowledgeTest />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/memos"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <Memos />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/lectures"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <Lectures />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/awards"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <IcTeamRecords key="award" kind="award" />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff-schedule"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <DutyRoster />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route path="/mock-ica" element={<ProtectedRoute adminOnly><Layout><MockIca /></Layout></ProtectedRoute>} />
        <Route
          path="/ica-visits"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <IcaVisits />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/material-requests"
          element={
            <ProtectedRoute>
              <Layout>
                <MaterialRequests />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/antibiogram"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <Antibiogram />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/cases"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <CommunicableCases />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/ic-rounds"
          element={
            <ProtectedRoute icRoundsAccess>
              <Layout>
                <ICRounds />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff-assessment"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <StaffAssessment />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/hand-hygiene"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <HandHygiene />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/nursing-rounds"
          element={
            <ProtectedRoute nursingRoundsAccess>
              <Layout>
                <NursingRounds />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/quality-rounds"
          element={
            <ProtectedRoute qualityRoundsAccess>
              <Layout>
                <QualityRounds />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/trackers"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <Trackers />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/hai-surveillance"
          element={
            <ProtectedRoute haiSurveillanceAccess>
              <Layout>
                <HaiSurveillance />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/monthly-isolation"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <MonthlyIsolation />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/aiir-calculator"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <AiirCalculator />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/hai-report"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <HaiReport />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/ssi-charts"
          element={
            <ProtectedRoute>
              <SsiCharts />
            </ProtectedRoute>
          }
        />
        <Route
          path="/hai-monthly-indicators"
          element={
            <ProtectedRoute haiSurveillanceAccess>
              <Layout>
                <MonthlyIndicators />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/ward-devices"
          element={
            <ProtectedRoute>
              <Layout>
                <WardDevices />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/monthly-sheets"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <MonthlySheets />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/hai-care-bundles"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <CareBundles />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/messages"
          element={
            <ProtectedRoute>
              <Layout>
                <Messages />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/notes"
          element={
            <ProtectedRoute adminOnly>
              <Layout>
                <Notes />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/ipc-calendar"
          element={
            <ProtectedRoute>
              <Layout>
                <IpcCalendar />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <Layout>
                <Profile />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </AuthProvider>
    </LanguageProvider>
  );
}
