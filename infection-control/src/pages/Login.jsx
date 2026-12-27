import { useCallback, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Languages } from "lucide-react";
import { useAuth } from "../lib/auth.jsx";
import { useLanguage } from "../lib/i18n.jsx";
import { supabase } from "../lib/supabaseClient";
import rabiaLogo from "../assets/rabia-logo.jpg";
import HandRubHero from "../components/HandRubHero.jsx";

export default function Login() {
  const { login } = useAuth();
  const { t, lang, toggleLang } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Lets a link elsewhere in the app (e.g. the "Doctor Login" button on the
  // public QR employee profile page) send the user straight to a specific
  // screen after signing in, instead of always landing on the default route.
  const next = searchParams.get("next");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // The hero reports how many germs are left every frame; write it straight
  // to the DOM instead of through React state.
  const countRef = useRef(null);
  const barRef = useRef(null);
  const onCount = useCallback((alive, total) => {
    if (countRef.current) countRef.current.textContent = String(alive);
    if (barRef.current) barRef.current.style.width = `${Math.round((1 - alive / Math.max(1, total)) * 100)}%`;
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const res = await login(username.trim(), password);
    setBusy(false);
    if (res.ok) navigate(next ? decodeURIComponent(next) : "/");
    else setError(res.error);
  }

  return (
    <div className="grid min-h-screen bg-slate-50 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      {/* Hand-rub microscope field */}
      <section className="relative min-h-[42vh] overflow-hidden bg-[#120D0A] text-[#F3ECE3] lg:min-h-screen">
        <HandRubHero onCount={onCount} />
        {/* keeps the words readable over the moving field */}
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,rgba(18,13,10,0.92)_0%,rgba(18,13,10,0.55)_38%,rgba(18,13,10,0)_62%,rgba(18,13,10,0)_88%,rgba(18,13,10,0.6)_100%)]" />
        <div className="pointer-events-none relative z-10 flex h-full min-h-[42vh] flex-col justify-between p-6 lg:min-h-screen lg:p-10">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-[#DDA886]">{t("Hand hygiene · Rabia Hospital")}</p>
          <div className="max-w-md">
            <h2 className="text-3xl font-bold leading-tight lg:text-5xl" style={{ fontFamily: "inherit" }}>
              {t("Clean hands save lives")}
            </h2>
            <p className="mt-3 text-sm text-[#D8CDBF] lg:text-base">{t("Move across the slide: like a 20–30 second hand rub, it clears the germs.")}</p>
            <div className="mt-5 flex items-end gap-4">
              <div>
                <p className="text-[11px] uppercase tracking-[0.14em] text-[#A99D8F]">{t("Germs left")}</p>
                <p ref={countRef} className="font-mono text-3xl font-semibold tabular-nums text-[#FFFDF9]" dir="ltr">
                  0
                </p>
              </div>
              <div className="mb-2 h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                <div ref={barRef} className="h-full rounded-full bg-[#CB8660]" style={{ width: "0%" }} />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Sign-in */}
      <section className="flex items-center justify-center px-4 py-10 lg:px-10">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center justify-between">
            <img src={rabiaLogo} alt="Rabia Hospital" className="h-14 w-auto object-contain" />
            <button
              type="button"
              onClick={toggleLang}
              className="flex min-h-[40px] items-center gap-1 rounded-full px-3 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <Languages className="h-3.5 w-3.5" />
              {lang === "ar" ? "English" : "العربية"}
            </button>
          </div>
          <h1 className="text-3xl font-bold text-slate-800">{t("Infection Control")}</h1>
          <p className="mb-8 mt-1 text-sm text-slate-500">{t("Infection Control System")}</p>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div>
              <label htmlFor="login-user" className="mb-1 block text-sm font-medium text-slate-600">{t("Username")}</label>
              <input
                id="login-user"
                autoComplete="username"
                className="w-full rounded-full border border-slate-300 bg-white px-4 py-3 text-base focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="login-pass" className="mb-1 block text-sm font-medium text-slate-600">{t("Password")}</label>
              <input
                id="login-pass"
                type="password"
                autoComplete="current-password"
                className="w-full rounded-full border border-slate-300 bg-white px-4 py-3 text-base focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            {supabase.isMock && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
                {t("Preview mode — try: owner / owner123 (full access) or ward / ward123 (entry only)")}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="mt-2 min-h-[48px] rounded-full bg-teal-600 px-4 py-3 text-base font-semibold text-white transition-colors hover:bg-teal-700 disabled:opacity-60"
            >
              {busy ? t("Signing in...") : t("Log in")}
            </button>
          </form>
          <p className="mt-8 text-xs text-slate-400">{t("Before every patient: clean your hands — the first of the 5 moments.")}</p>
        </div>
      </section>
    </div>
  );
}
