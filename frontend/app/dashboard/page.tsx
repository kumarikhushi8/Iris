"use client";
import { useEffect, useState } from "react";
import { useIris } from "@/components/IrisProvider";
import { Offline } from "@/components/Offline";
import { SignInPrompt } from "@/components/SignInPrompt";
import { api, type DashboardStats } from "@/lib/api";

const MOST_SHOWN = 60;

export default function HealthPage() {
  const { engine, auth, signedIn, offline, notify } = useIris();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [error, setError] = useState("");
  const [measuring, setMeasuring] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!signedIn) return;
    let current = true;
    api<DashboardStats>("/dashboard/stats")
      .then((s) => { if (current) { setStats(s); setError(""); } })
      .catch((e: Error) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [signedIn, offline, round]);

  const score = stats?.evaluationTrend.at(-1)?.accuracyScore ?? 0;
  // Older servers don't send evaluatedCount; a flat zero there means "never measured".
  const measured = !!stats && (stats.evaluatedCount ?? (score > 0 ? 1 : 0)) > 0;
  const accuracy = measured ? Math.round(score * 100) : 0;
  useEffect(() => engine.setAccuracy(accuracy), [engine, accuracy]);

  async function measure() {
    setMeasuring(true);
    try {
      const { total } = await api<{ total: number }>("/evaluation/run", { method: "POST" });
      if (total === 0) notify({ text: "Nothing could be checked. The AI may be busy, so try again in a minute.", error: true });
      setRound((n) => n + 1);
    } catch (e) {
      notify({ text: `The check didn’t finish. ${(e as Error).message}`, error: true });
    } finally {
      setMeasuring(false);
    }
  }

  if (auth === "signedOut") {
    return <SignInPrompt title="Sign in to see build health">See how your builds are doing, and how often Iris gets the cause right.</SignInPrompt>;
  }
  if (offline) return <Offline what="your numbers" />;

  return (
    <main className="page">
      <h1>Is Iris helping?</h1>
      {error && <div className="panel narrow" role="alert">Your numbers didn’t load. {error}</div>}
      {!stats && !error && <div className="panel narrow" role="status">Counting builds…</div>}
      {stats && (
        <div className="column wide">
          <Builds {...stats.builds} />
          <div className="pair">
            <section className="panel panel-gold">
              <h2>Fixes that reached you</h2>
              <p className="big">{stats.diagnoses.validated} of {stats.diagnoses.total}</p>
              <p className="note">failed builds had a fix that passed your tests.</p>
            </section>
            <section className="panel">
              <h2>Correct diagnoses</h2>
              <p className="big">{measured ? `${accuracy}%` : "Not yet"}</p>
              <p className="note">
                {measured
                  ? "Right cause found, checked against past failures with known answers."
                  : stats.labelledCount
                    ? `${stats.labelledCount} past ${stats.labelledCount > 1 ? "failures have" : "failure has"} a cause you confirmed. Check whether Iris still gets ${stats.labelledCount > 1 ? "them" : "it"} right.`
                    : "Approve a fix and its cause becomes a known answer to check Iris against."}
              </p>
              {!!stats.labelledCount && (
                <button className="btn btn-soft" onClick={measure} disabled={measuring}>{measuring ? "Checking, this can take a few minutes…" : measured ? "Check again" : "Check now"}</button>
              )}
            </section>
          </div>
        </div>
      )}
    </main>
  );
}

function Builds({ success, failed, total }: DashboardStats["builds"]) {
  // Passing builds were not recorded at first. With none on record, a pass rate
  // would read 0% for a perfectly healthy repo.
  const rate = success > 0 ? Math.round((success / total) * 100) : null;
  const faces = Array.from({ length: Math.min(total, MOST_SHOWN) }, (_, i) => i < Math.round((success / total) * Math.min(total, MOST_SHOWN)));
  return (
    <section className="panel">
      <div className="fix-meta">
        <h2>{total === 0 ? "No builds yet" : rate === null ? `${failed} failed ${failed > 1 ? "builds" : "build"} caught` : `${rate}% of builds passed`}</h2>
        {rate !== null && <span className="note">{success} passed, {failed} failed</span>}
      </div>
      {total === 0
        ? <p className="note">They show up here once a connected repo runs its CI.</p>
        : <div className="faces" aria-hidden="true">{faces.map((ok, i) => <Face key={i} ok={ok} />)}</div>}
    </section>
  );
}

function Face({ ok }: { ok: boolean }) {
  return (
    <svg width="42" height="42" viewBox="0 0 42 42">
      <path d="M20 8q0-5 5-7 1 6-5 7z" fill="#2F9E86" />
      <path d="M2 25C2 12 10 7 21 7S40 12 40 25C40 36 32 41 21 41S2 36 2 25Z" fill={ok ? "#7FF0C8" : "#FF9FA8"} />
      <path
        d={ok ? "M12 19v1M30 19v1M12 27q9 8 18 0" : "M10 17l5 4M15 17l-5 4M27 17l5 4M32 17l-5 4M13 32q8-8 16 0"}
        fill="none" stroke="#2B1237" strokeWidth="3.4" strokeLinecap="round"
      />
    </svg>
  );
}
