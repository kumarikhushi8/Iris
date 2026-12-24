"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ConnectRepo } from "@/components/ConnectRepo";
import { useIris } from "@/components/IrisProvider";
import { Offline } from "@/components/Offline";
import { SignInPrompt } from "@/components/SignInPrompt";
import { housePosition } from "@/components/world/World";
import { api, type AutonomyLevel, type Repo } from "@/lib/api";

const LEVELS: { level: AutonomyLevel; label: string }[] = [
  { level: "comment_only", label: "Comment only" },
  { level: "draft_pr_eligible", label: "Draft PR" },
];

export default function ReposPage() {
  return <Suspense><Repos /></Suspense>;
}

function Repos() {
  const { engine, auth, repos, reposLoaded, offline, setRepos } = useIris();
  const router = useRouter();
  const fromGithub = useSearchParams().get("installation_id") ?? "";
  const [connecting, setConnecting] = useState(!!fromGithub);

  if (auth === "signedOut") {
    return <SignInPrompt title="Sign in to manage repos">Choose which repos Iris watches, and what it may do in each one.</SignInPrompt>;
  }
  if (offline) return <Offline what="your repos" />;

  return (
    <main className="page">
      <h1>{reposLoaded && repos.length === 0 ? "Give Iris a repo to watch" : "Repos Iris watches"}</h1>
      <div className="column narrow">
        {!reposLoaded && auth === "signedIn" && <div className="panel" role="status">Fetching your repos…</div>}
        {repos.map((repo) => <RepoCard key={repo.id} repo={repo} />)}
        {reposLoaded && <button className="btn btn-main" onClick={() => setConnecting(true)}>Connect a repo</button>}
      </div>
      {connecting && reposLoaded && (
        <ConnectRepo
          installation={fromGithub || repos[0]?.installationId || ""}
          onClose={() => { setConnecting(false); if (fromGithub) router.replace("/repos"); }}
          onConnected={(repo) => {
            setRepos((list) => [...list.filter((r) => r.id !== repo.id), repo]);
            engine.say("New neighbour!");
            engine.feel("happy", 1500);
            engine.burstAt(housePosition(repos.length), 640);
          }}
        />
      )}
    </main>
  );
}

function RepoCard({ repo }: { repo: Repo }) {
  const { engine, userId, setRepos, notify } = useIris();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function change(level: AutonomyLevel) {
    if (level === repo.autonomyLevel || busy) return;
    setBusy(true);
    try {
      await api(`/repos/${repo.id}/autonomy`, { userId, method: "PATCH", body: { autonomyLevel: level } });
      setRepos((list) => list.map((r) => (r.id === repo.id ? { ...r, autonomyLevel: level } : r)));
      engine.say(level === "draft_pr_eligible" ? "I’ll draft PRs you approve." : "Just comments. Got it.");
    } catch (e) {
      notify({ text: `The setting didn’t change. ${(e as Error).message}`, error: true });
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!confirming) { setConfirming(true); return; }
    setBusy(true);
    try {
      await api(`/repos/${repo.id}`, { userId, method: "DELETE" });
      setRepos((list) => list.filter((r) => r.id !== repo.id));
      engine.say("Bye, little mushroom.");
    } catch (e) {
      notify({ text: `${repo.name} is still connected. ${(e as Error).message}`, error: true });
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <section className="panel">
      <div className="fix-meta">
        <h2>{repo.name}</h2>
        <button className="link" onClick={disconnect} onBlur={() => setConfirming(false)} disabled={busy}>
          {confirming ? "Press again to disconnect" : "Disconnect"}
        </button>
      </div>
      <div className="switch" role="group" aria-label={`What Iris may do in ${repo.name}`}>
        {LEVELS.map(({ level, label }) => (
          <button key={level} aria-pressed={repo.autonomyLevel === level} onClick={() => change(level)}>{label}</button>
        ))}
      </div>
      <p className="note">
        {repo.autonomyLevel === "draft_pr_eligible"
          ? "Door lit: when you approve a fix, Iris opens a draft PR. It never merges."
          : "Door closed: Iris only comments the cause on the PR. No code is sent to GitHub."}
      </p>
    </section>
  );
}
