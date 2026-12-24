"use client";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useIris } from "@/components/IrisProvider";

export default function Home() {
  const { engine, auth, waiting, live, demo, pipeline, repos, reposLoaded, offline, approvals } = useIris();

  if (auth === "signedOut") {
    return (
      <main className="hero">
        <h1>CI broke?<br />Iris tested a fix.</h1>
        <p>
          Iris reads the failing log, finds the cause, and runs your tests on a fix in a sealed sandbox.
          Nothing reaches your repo until you approve it.
        </p>
        <div className="actions">
          <button className="btn btn-main" onClick={() => signIn("github")}>Sign in with GitHub</button>
          <button className="btn btn-plain" onClick={() => engine.playDemo()}>Break a test build</button>
        </div>
      </main>
    );
  }

  const noRepos = reposLoaded && repos.length === 0;
  const headline = offline
    ? "Iris can’t reach the server"
    : waiting
      ? `${waiting} ${waiting > 1 ? "fixes need" : "fix needs"} your call`
      : live.tone === "work" && !demo
        ? "Iris is on a broken build"
        : noRepos ? "Give Iris a repo to watch" : approvals ? "Nothing needs you" : "One moment";
  const shown = demo ?? pipeline;
  const where = demo
    ? "Demo build, nothing real is touched"
    : shown.repo && shown.stage !== "idle" && shown.stage !== "decided"
      ? `${shown.repo} / ${shown.branch} / ${shown.commitSha?.slice(0, 7)}`
      : repos.length ? `Watching ${repos.length} ${repos.length > 1 ? "repos" : "repo"}` : "No repos connected yet";

  return (
    <main className="hero">
      <h1>{headline}</h1>
      <div className="ticket" aria-live="polite">
        <span className="mono">{where}</span>
        <span className={`status status-${live.tone}`}>{offline && !demo ? "Trying again every few seconds." : live.text}</span>
      </div>
      <div className="actions">
        {waiting > 0
          ? <Link className="btn btn-main" href="/approvals">Review {waiting} {waiting > 1 ? "fixes" : "fix"}</Link>
          : <Link className="btn btn-main" href="/repos">{noRepos ? "Connect a repo" : "See your repos"}</Link>}
        <button className="btn btn-plain" onClick={() => engine.playDemo()}>Watch a demo</button>
      </div>
    </main>
  );
}
