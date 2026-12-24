"use client";
import Link from "next/link";
import { FixCard } from "@/components/FixCard";
import { useIris } from "@/components/IrisProvider";
import { Offline } from "@/components/Offline";
import { SignInPrompt } from "@/components/SignInPrompt";

export default function ApprovalsPage() {
  const { auth, approvals, offline } = useIris();

  if (auth === "signedOut") {
    return <SignInPrompt title="Sign in to review fixes">Iris needs to know who you are before it shows fixes for your repos.</SignInPrompt>;
  }
  if (offline) return <Offline what="your fixes" />;
  if (!approvals) return <main className="page"><h1 role="status">Fetching your fixes…</h1></main>;
  if (approvals.length === 0) {
    return (
      <main className="page">
        <h1>All caught up</h1>
        <div className="panel narrow">
          <p>Nothing needs you right now. Iris is watching your builds, and brings a fix here when it has one to show you.</p>
          <Link className="btn btn-main" href="/">Back home</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <h1>{approvals.length} {approvals.length > 1 ? "fixes" : "fix"} waiting on you</h1>
      <div className="stack">
        {approvals.length > 2 && <i className="behind behind-2" aria-hidden="true" />}
        {approvals.length > 1 && <i className="behind behind-1" aria-hidden="true" />}
        <FixCard key={approvals[0].id} approval={approvals[0]} />
      </div>
    </main>
  );
}
