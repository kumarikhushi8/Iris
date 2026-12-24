"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type AutonomyLevel, type Repo } from "@/lib/api";
import { useIris } from "./IrisProvider";

const APP_SLUG = process.env.NEXT_PUBLIC_GITHUB_APP_SLUG ?? "iris-copilot";
interface GithubRepo { id: number; full_name: string }

/**
 * GitHub sends people back with ?installation_id=… after installing the app,
 * and anyone with a connected repo already has one, so the id only has to be
 * typed as a last resort.
 */
export function ConnectRepo({ installation, onClose, onConnected }: {
  installation: string;
  onClose: () => void;
  onConnected: (repo: Repo) => void;
}) {
  const { userId, repos } = useIris();
  const dialog = useRef<HTMLDialogElement>(null);
  const [installationId, setInstallationId] = useState(installation);
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<GithubRepo[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [level, setLevel] = useState<AutonomyLevel>("comment_only");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { dialog.current?.showModal(); }, []);

  useEffect(() => {
    if (!installationId || !userId) return;
    let current = true;
    api<GithubRepo[]>(`/repos/installation/${encodeURIComponent(installationId)}/repositories`, { userId })
      .then((list) => { if (current) { setFound(list); setError(""); } })
      .catch((e: Error) => { if (current) { setError(`Couldn’t list your repos. ${e.message}`); setInstallationId(""); } });
    return () => { current = false; };
  }, [installationId, userId]);

  const connected = new Set(repos.map((r) => r.githubRepoId));
  const options = found?.filter((r) => !connected.has(String(r.id))) ?? [];
  const selected = options.find((r) => String(r.id) === chosen) ?? options[0];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!installationId) { setInstallationId(typed.trim()); return; }
    if (!selected) return;
    setSaving(true);
    try {
      onConnected(await api<Repo>("/repos", {
        userId, method: "POST",
        body: { githubRepoId: String(selected.id), name: selected.full_name, installationId, autonomyLevel: level },
      }));
      dialog.current?.close();
    } catch (err) {
      setError(`Couldn’t connect it. ${(err as Error).message}`);
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} className="dialog" aria-labelledby="connect-title" onClose={onClose}>
      <form onSubmit={submit}>
        <h2 id="connect-title">Connect a repo</h2>
        <p>
          Don’t see yours? <a href={`https://github.com/apps/${APP_SLUG}/installations/new`}>Add it to the Iris GitHub App</a> first.
        </p>

        {!installationId ? (
          <label>
            GitHub App installation ID
            <input value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" pattern="[0-9]+" required placeholder="12345678" />
          </label>
        ) : !found ? (
          <p role="status">Looking for your repos…</p>
        ) : options.length === 0 ? (
          <p role="status">Every repo this installation can see is already connected.</p>
        ) : (
          <>
            <label>
              Repository
              <select value={selected ? String(selected.id) : ""} onChange={(e) => setChosen(e.target.value)}>
                {options.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}
              </select>
            </label>
            <fieldset>
              <legend>What Iris may do</legend>
              <label><input type="radio" name="level" checked={level === "comment_only"} onChange={() => setLevel("comment_only")} />Comment only</label>
              <label><input type="radio" name="level" checked={level === "draft_pr_eligible"} onChange={() => setLevel("draft_pr_eligible")} />Open draft PRs I approve</label>
            </fieldset>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}

        <div className="actions end">
          <button type="button" className="btn btn-quiet" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="btn btn-main" disabled={saving || (!!installationId && !selected)}>
            {!installationId ? "Find my repos" : saving ? "Connecting…" : "Connect"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
