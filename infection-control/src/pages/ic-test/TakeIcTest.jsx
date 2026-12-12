import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { AlertTriangle, Clock } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useEnglishOnlyPage } from "./englishOnly";
import SignaturePad from "../../components/SignaturePad";
import rabiaLogo from "../../assets/rabia-logo.jpg";

const SIGNATURES_BUCKET = "employee-health-attachments";
const MAX_LEAVES = 1; // leaving the page once ends the test

// Public — reached from the department test QR or the employee's badge.
// The test runs on the server (cloudflare/worker/ictest.js): the phone only
// gets the questions, never the correct answers, and starting the test uses
// up the attempt — a second page or a reload can't start another one.
// One question at a time, a fixed time per question, no going back.
export default function TakeIcTest() {
  const { employeeId } = useParams();
  useEnglishOnlyPage();
  const api = (name, body) => supabase.cf.icTest(name, body);

  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [phase, setPhase] = useState("intro"); // intro | running | result
  const [test, setTest] = useState(null); // { attempt_id, questions, seconds_per_question }
  const [index, setIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [, setLeftCount] = useState(0);
  const [endedForLeaving, setEndedForLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [retakeCode, setRetakeCode] = useState("");
  const [retakeError, setRetakeError] = useState("");
  const answersRef = useRef({});
  const [, setTick] = useState(0); // re-render after choosing an answer
  // Questions in Arabic or English (the person's choice, remembered on this phone)
  const [qLang, setQLang] = useState(() => {
    try {
      return localStorage.getItem("ic_test_lang") === "ar" ? "ar" : "en";
    } catch {
      return "en";
    }
  });
  function switchLang() {
    const next = qLang === "ar" ? "en" : "ar";
    setQLang(next);
    try {
      localStorage.setItem("ic_test_lang", next);
    } catch {
      /* not saved */
    }
  }
  const leftRef = useRef(0);
  const reasonsRef = useRef([]); // how the person left the test (tab / app / closed...)
  const finishingRef = useRef(false);
  const submittedRef = useRef(false); // the server has the answers
  const signatureRef = useRef(null);

  async function load() {
    setLoading(true);
    const { data, error: err } = await api("info", { employee_id: employeeId });
    if (err || !data) setNotFound(true);
    else setInfo(data);
    setLoading(false);
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId]);

  const locked = info && info.attempts_used >= info.max_attempts;

  async function startTest() {
    // Full screen where the phone allows it (Android); leaving it counts as leaving the test.
    try {
      await document.documentElement.requestFullscreen?.({ navigationUI: "hide" });
    } catch {
      /* not supported (e.g. iPhone) — the other checks still apply */
    }
    setStarting(true);
    setError("");
    const { data, error: err } = await api("start", { employee_id: employeeId });
    setStarting(false);
    if (err || !data) {
      setError(err?.message || "Could not start the test");
      load();
      return;
    }
    answersRef.current = {};
    leftRef.current = 0;
    reasonsRef.current = [];
    finishingRef.current = false;
    submittedRef.current = false;
    setLeftCount(0);
    setEndedForLeaving(false);
    setTest(data);
    setIndex(0);
    setSecondsLeft(data.test_seconds);
    setPhase("running");
  }

  async function finishTest(forLeaving = false) {
    if (finishingRef.current || !test) return;
    finishingRef.current = true;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    if (forLeaving) setEndedForLeaving(true);
    setPhase("result");
    for (let tries = 0; tries < 4; tries++) {
      const { data, error: err } = await api("submit", { attempt_id: test.attempt_id, answers: answersRef.current, left_count: leftRef.current, exit_reasons: reasonsRef.current });
      if (data) {
        submittedRef.current = true;
        setResult(data);
        return;
      }
      if (err?.code === "LOCKED") {
        setError("This test was already submitted.");
        return;
      }
      await new Promise((r) => setTimeout(r, 1500 * (tries + 1)));
    }
    setError("Could not send your answers — check your connection and tell Infection Control.");
  }

  function next() {
    if (!test) return;
    if (index + 1 >= test.questions.length) finishTest();
    else setIndex((i) => i + 1);
  }
  const nextRef = useRef(next);
  nextRef.current = next;

  // One countdown for the whole test (10 minutes): when it runs out the
  // answers given so far are submitted.
  useEffect(() => {
    if (phase !== "running") return;
    const id = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          reasonsRef.current = [...reasonsRef.current, "time_up"];
          setTimeout(() => finishTest(), 0);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Leaving the test counts: switching app or tab, split screen / pop-up
  // window (the page loses focus), locking the phone, or the back button.
  // The first time shows a warning; the second ends the test.
  useEffect(() => {
    if (phase !== "running") return;
    let lastLeave = 0;
    function left(reason) {
      const now = Date.now();
      if (now - lastLeave < 1500) return; // one leave can fire several events
      lastLeave = now;
      reasonsRef.current = [...reasonsRef.current, reason];
      leftRef.current += 1;
      setLeftCount(leftRef.current);
      if (leftRef.current >= MAX_LEAVES) finishTest(true);
    }
    const onVis = () => document.visibilityState === "hidden" && left("tab_hidden");
    const onFs = () => !document.fullscreenElement && left("fullscreen_exit");
    const fsAtStart = !!document.fullscreenElement;
    if (fsAtStart) document.addEventListener("fullscreenchange", onFs);
    const onBlur = () => left("window_blur");
    const onUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    history.pushState({ icTest: true }, "");
    const onPop = () => {
      history.pushState({ icTest: true }, "");
      left("back_button");
    };
    // Closing the tab / browser: send the answers given so far, so the test
    // is submitted (and counted) even though the page is gone.
    const onHide = () => {
      // Also when the test was just ending: that request may be cut off by the
      // closing page, and the server ignores a second submit anyway.
      if (submittedRef.current || !test) return;
      finishingRef.current = true;
      const body = JSON.stringify({ attempt_id: test.attempt_id, answers: answersRef.current, left_count: leftRef.current + 1, exit_reasons: [...reasonsRef.current, "page_closed"] });
      navigator.sendBeacon?.("/api/ic-test/submit", new Blob([body], { type: "application/json" }));
    };
    const block = (e) => e.preventDefault();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("popstate", onPop);
    document.addEventListener("copy", block);
    document.addEventListener("contextmenu", block);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVis);
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("copy", block);
      document.removeEventListener("contextmenu", block);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  async function handleSaveSignature() {
    if (!signatureRef.current?.hasSignature()) {
      setError("Your signature is required to save the result");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const blob = await signatureRef.current.toBlob();
      const path = `ic-test-signatures/${employeeId}/${Date.now()}.png`;
      const { error: upErr } = await supabase.storage.from(SIGNATURES_BUCKET).upload(path, blob);
      if (upErr) throw upErr;
      const { error: updErr } = await supabase.from("ic_test_attempts").update({ employee_signature_path: path }).eq("id", test.attempt_id);
      if (updErr) throw updErr;
      setSaved(true);
    } catch (err) {
      setError("Could not save: " + err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleRetake(e) {
    e.preventDefault();
    setRetakeError("");
    const { error: err } = await api("retake", { employee_id: employeeId, code: retakeCode });
    if (err) {
      setRetakeError(err.message || "Incorrect code");
      return;
    }
    setRetakeCode("");
    load();
  }

  const header = (
    <div className="relative flex flex-col items-center gap-1 border-b border-slate-200 pb-4 text-center">
      <img src={rabiaLogo} alt="Rabia Hospital" className="h-16 w-auto object-contain" />
      {info?.set && <p className="mt-1 text-sm font-bold text-slate-800">{info.set.title}</p>}
      {info?.set?.policy_no && <p className="text-xs text-slate-400">{info.set.policy_no}</p>}
    </div>
  );

  if (loading) return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-400">Loading...</div>;
  if (notFound || !info) return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-400">Employee not found.</div>;
  if (!info.set || !info.set.questions) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-8">
        <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {header}
          <p className="mt-4 text-center text-sm text-slate-500">No test is configured yet for your department.</p>
        </div>
      </div>
    );
  }

  const q = test?.questions?.[index];
  const total = test?.questions?.length || info.set.questions;
  const watermark = `${info.employee.name} · ${employeeId.slice(0, 8)}`;

  return (
    <div className="min-h-screen select-none bg-slate-50 px-4 py-8" style={{ WebkitUserSelect: "none", WebkitTouchCallout: "none" }}>
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {header}
        <div className="mt-3 text-center text-sm text-slate-600">
          {info.employee.name} · {info.employee.department}
        </div>

        {locked && phase === "intro" && (
          <div className="mt-5 flex flex-col gap-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
              <p className="text-sm font-semibold text-slate-700">
                {info.last?.unfinished ? "Your test was started but not finished." : "You have already completed this test."}
              </p>
              {info.last && !info.last.unfinished && (
                <p className="mt-1 text-sm text-slate-600">
                  Your score: {info.last.score}/{info.last.total} —{" "}
                  <span className={info.last.passed ? "font-semibold text-emerald-700" : "font-semibold text-red-700"}>{info.last.passed ? "Pass" : "Fail"}</span>
                </p>
              )}
              <p className="mt-2 text-xs text-slate-400">Ask the Infection Control department for a retake code if you need to test again.</p>
            </div>
            <form onSubmit={handleRetake} className="flex flex-col gap-2">
              <input className="input text-center uppercase tracking-widest" placeholder="Retake code" value={retakeCode} onChange={(e) => setRetakeCode(e.target.value)} />
              {retakeError && <p className="text-center text-xs text-red-600">{retakeError}</p>}
              <button type="submit" className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700">
                Unlock retake
              </button>
            </form>
          </div>
        )}

        {!locked && phase === "intro" && (
          <div className="mt-5 flex flex-col items-center gap-3">
            <p className="text-center text-sm text-slate-600">
              This test has {info.set.questions} questions, shown one at a time. You have {Math.round((info.test_seconds || 600) / 60)} minutes for the whole test and cannot go back.
            </p>
            <ul className="list-disc ps-5 text-start text-xs text-red-600">
              <li>Once you press Start, your attempt is used — closing or reloading the page does not give a new one.</li>
              <li>Stay on this page. Leaving it even once — switching apps, split screen, pop-up windows, closing full screen, notifications or going back — ends the test and submits your answers.</li>
              <li>Turn on Do Not Disturb before you start so calls and messages don&apos;t end your test.</li>
            </ul>
            <div className="flex items-center gap-2 text-sm text-slate-600">
              <span>Questions language / لغة الأسئلة:</span>
              <div className="flex rounded-lg border border-slate-200 p-0.5 text-xs">
                {[
                  ["en", "English"],
                  ["ar", "عربي"],
                ].map(([k, l]) => (
                  <button key={k} type="button" onClick={() => qLang !== k && switchLang()} className={`rounded-md px-3 py-1 font-semibold ${qLang === k ? "bg-teal-600 text-white" : "text-slate-500"}`}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-center text-sm text-red-700">{error}</p>}
            <button onClick={startTest} disabled={starting} className="rounded-lg bg-teal-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
              {starting ? "Starting..." : "Start Test"}
            </button>
          </div>
        )}

        {phase === "running" && q && (
          <div className="relative mt-5 flex flex-col gap-4">
            <div className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 text-sm font-bold text-amber-700">
              <span>
                Question {index + 1} / {total}
              </span>
              <button type="button" onClick={switchLang} className="rounded-md border border-amber-300 bg-white px-2 py-0.5 text-xs font-semibold text-amber-800 hover:bg-amber-100">
                {qLang === "ar" ? "English" : "عربي"}
              </button>
              <span className={`flex items-center gap-1 ${secondsLeft <= 60 ? "text-red-600" : ""}`}>
                <Clock className="h-4 w-4" />
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
              </span>
            </div>
            <div className="relative overflow-hidden rounded-xl border border-slate-200 p-4">
              {/* Faint name watermark: a photo of the question shows whose test it was. */}
              <div aria-hidden className="pointer-events-none absolute inset-0 flex flex-wrap content-around justify-around gap-6 opacity-[0.07]">
                {Array.from({ length: 6 }).map((_, i) => (
                  <span key={i} className="-rotate-12 whitespace-nowrap text-sm font-bold text-slate-900">
                    {watermark}
                  </span>
                ))}
              </div>
              <p dir={qLang === "ar" && q.text_ar ? "rtl" : "ltr"} className="relative mb-3 text-sm font-medium text-slate-800">
                {qLang === "ar" && q.text_ar ? q.text_ar : q.text}
              </p>
              <div dir={qLang === "ar" && q.text_ar ? "rtl" : "ltr"} className="relative flex flex-col gap-1.5">
                {q.options.map((o) => (
                  <button
                    type="button"
                    key={o.i}
                    onClick={() => {
                      answersRef.current[q.id] = o.i;
                      setTick((n) => n + 1);
                    }}
                    className={`rounded-lg border px-3 py-2 text-start text-sm ${
                      answersRef.current[q.id] === o.i ? "border-teal-500 bg-teal-50 text-teal-800" : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {qLang === "ar" && o.text_ar ? o.text_ar : o.text}
                  </button>
                ))}
              </div>
            </div>
            <button onClick={next} className="self-center rounded-lg bg-teal-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-teal-700">
              {index + 1 >= total ? "Submit" : "Next"}
            </button>
          </div>
        )}

        {phase === "result" && (
          <div className="mt-5 flex flex-col gap-4">
            {endedForLeaving && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>The test ended because you left the test page.</span>
              </div>
            )}
            {!result && !error && <p className="text-center text-sm text-slate-500">Sending your answers...</p>}
            {result && (
              <div className={`rounded-xl p-4 text-center ${result.passed ? "bg-emerald-50" : "bg-red-50"}`}>
                <p className={`text-2xl font-bold ${result.passed ? "text-emerald-700" : "text-red-700"}`}>
                  {result.score}/{result.total}
                </p>
                <p className={`text-sm font-semibold ${result.passed ? "text-emerald-700" : "text-red-700"}`}>{result.passed ? "Pass" : "Fail"}</p>
              </div>
            )}
            <p className="text-center text-xs text-slate-500">Infection Control will review your answers with you.</p>
            {result && !saved && (
              <div className="mt-2 flex flex-col gap-2 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-600">Employee signature</p>
                  <button type="button" onClick={() => signatureRef.current?.clear()} className="text-xs text-slate-400 hover:text-red-500">
                    Clear
                  </button>
                </div>
                <p className="text-xs text-slate-500">I completed this test myself and will comply with the hospital infection prevention policies.</p>
                <SignaturePad ref={signatureRef} />
                <button onClick={handleSaveSignature} disabled={saving} className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-60">
                  {saving ? "Saving..." : "Confirm & Save"}
                </button>
              </div>
            )}
            {error && <p className="text-center text-xs text-red-600">{error}</p>}
            {saved && <p className="text-center text-sm font-medium text-emerald-700">Saved. Thank you.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
