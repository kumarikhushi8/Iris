"use client";
import { useIris } from "./IrisProvider";

export function Offline({ what }: { what: string }) {
  const { reload } = useIris();
  return (
    <main className="page">
      <h1>Iris can’t reach the server</h1>
      <div className="panel narrow">
        <p>The Iris server isn’t answering, so {what} can’t load right now. Nothing is lost.</p>
        <button className="btn btn-main" onClick={reload}>Try again</button>
      </div>
    </main>
  );
}
