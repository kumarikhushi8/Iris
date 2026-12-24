"use client";
import { useRef, useState } from "react";
import { type Approval, type Decision, wasReallyTested } from "@/lib/api";
import { useIris } from "./IrisProvider";

const SWIPE = 130;

/** One fix as evidence: what broke, the change, the proof, and what approving will do. */
export function FixCard({ approval }: { approval: Approval }) {
  const { engine, decide } = useIris();
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [leaving, setLeaving] = useState<Decision | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const from = useRef(0);

  const { diagnosis } = approval;
  const { build } = diagnosis;
  const run = diagnosis.sandboxRuns[0];
  const tested = wasReallyTested(run);
  const opensPr = build.repo.autonomyLevel === "draft_pr_eligible";

  function finish(decision: Decision) {
    if (leaving) return;
    setLeaving(decision);
    engine.leanToward(0);
    if (decision === "approve") {
      engine.celebrate();
      engine.say(opensPr ? "Yes! Sending it to the gate." : "Good to know I got it.");
    } else {
      engine.feel("worried", 1500);
      engine.say(decision === "reject" ? "Fair. Not this one." : "On it. Let me try again.");
    }
    // Matches the .fix-card transition in globals.css.
    setTimeout(() => decide(approval, decision, decision === "request-changes" ? note.trim() || undefined : undefined), 280);
  }

  function release() {
    if (!dragging) return;
    setDragging(false);
    if (x > SWIPE) finish("approve");
    else if (x < -SWIPE) finish("reject");
    else { setX(0); engine.leanToward(0); }
  }

  const shift = leaving ? (leaving === "approve" ? 1600 : -1600) : x;
  const pull = Math.min(1, Math.max(0, Math.abs(x) - 20) / 90);

  return (
    <article
      className="panel fix-card"
      data-dragging={dragging || undefined}
      style={shift ? { transform: `translate(${shift}px, ${Math.abs(shift) * 0.05}px) rotate(${shift * 0.03}deg)` } : undefined}
      onPointerDown={(e) => {
        if (leaving || e.button !== 0 || (e.target as Element).closest("button, a, pre, .diff, form")) return;
        from.current = e.clientX;
        setDragging(true);
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!dragging) return;
        setX(e.clientX - from.current);
        engine.leanToward(e.clientX - from.current);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <span className="stamp stamp-yes" style={{ opacity: x > 0 ? pull : 0 }} aria-hidden="true">{opensPr ? "Open draft PR" : "Correct"}</span>
      <span className="stamp stamp-no" style={{ opacity: x < 0 ? pull : 0 }} aria-hidden="true">Reject</span>

      <div className="fix-meta">
        <span className="mono">{build.repo.name} / {build.branch} / {build.commitSha.slice(0, 7)}</span>
        {diagnosis.confidence !== null && <span className="chip">{Math.round(diagnosis.confidence * 100)}% sure of the cause</span>}
      </div>
      <h2>{diagnosis.rootCause ?? "Iris didn’t record a cause for this one."}</h2>

      {diagnosis.proposedDiff && <Diff text={diagnosis.proposedDiff} />}

      <div className="fix-proof">
        {tested
          ? <span className="proof-good"><Tick />Your own npm test passed on this fix</span>
          : <span className="proof-bad">Not tested. The sandbox wasn’t available, so nothing was run.</span>}
        {run?.testLog && (
          <button className="link" onClick={() => setShowLog(!showLog)} aria-expanded={showLog}>
            {showLog ? "Hide test log" : "Show test log"}
          </button>
        )}
      </div>
      {showLog && <pre className="log" tabIndex={0}>{run.testLog}</pre>}

      <div className="actions">
        <button className="btn btn-main grow" onClick={() => finish("approve")}>{opensPr ? "Approve and open draft PR" : "Mark as correct"}</button>
        <button className="btn btn-soft" onClick={() => setAsking(!asking)} aria-expanded={asking}>Request changes</button>
        <button className="btn btn-quiet" onClick={() => finish("reject")}>Reject</button>
      </div>
      {asking && (
        <form className="ask" onSubmit={(e) => { e.preventDefault(); finish("request-changes"); }}>
          <label>
            What should be different?
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} autoFocus placeholder="Fix the calculation, don’t change the test" />
          </label>
          <button className="btn btn-main">Ask for a new fix</button>
        </form>
      )}
      <p className="note">
        {opensPr
          ? `Opens a draft PR into ${build.branch}. Iris can’t merge it, only you can.`
          : "This repo is comment only, so no PR will be opened."}
      </p>
    </article>
  );
}

function Diff({ text }: { text: string }) {
  return (
    <div className="diff" tabIndex={0} role="region" aria-label="Proposed change">
      {text.replace(/\n$/, "").split("\n").map((line, i) => {
        const added = line.startsWith("+") && !line.startsWith("+++");
        const removed = line.startsWith("-") && !line.startsWith("---");
        return <div key={i} className={added ? "added" : removed ? "removed" : undefined}>{line || " "}</div>;
      })}
    </div>
  );
}

function Tick() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="10" fill="#0B6B50" />
      <path d="M5.5 10.5l3 3 6-7" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
