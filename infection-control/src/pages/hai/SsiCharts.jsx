import { Navigate } from "react-router-dom";
import Layout from "../../components/layout/Layout.jsx";
import YaminSsiDashboard from "../../components/hai/YaminSsiDashboard.jsx";
import { useAuth } from "../../lib/auth.jsx";
import { supabase } from "../../lib/supabaseClient.js";
import { canOpenSsiCharts } from "../../lib/ssiChartsAccess.js";

export default function SsiCharts() {
  const { session } = useAuth();
  if (!canOpenSsiCharts(session, supabase)) return <Navigate to="/" replace />;
  return (
    <Layout>
      <YaminSsiDashboard />
    </Layout>
  );
}
