"use client";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode,
} from "react";
import { usePreference, useReducedMotion } from "@/hooks/usePreference";
import { api, type Approval, type Decision, type Pipeline, type Repo } from "@/lib/api";
import { resolveIrisUserId } from "@/lib/iris-user";
import { describe } from "@/lib/pipeline-text";
import { WorldEngine, type Place } from "@/lib/world/engine";

/** How long a decision can be undone before it is sent. Approving can open a real pull request. */
const UNDO_MS = 5000;
const APPROVALS_EVERY = 10_000;
const PIPELINE_EVERY = 3_000;

export interface Toast { id: number; text: string; error?: boolean; undo?: boolean; link?: string }

interface IrisContext {
  engine: WorldEngine;
  auth: "loading" | "signedIn" | "signedOut";
  signedIn: boolean;
  name: string;
  userId: string | null;
  /** null while loading for the first time. */
  approvals: Approval[] | null;
  waiting: number;
  repos: Repo[];
  reposLoaded: boolean;
  /** The last request to the Iris API failed. */
  offline: boolean;
  pipeline: Pipeline;
  live: ReturnType<typeof describe>;
  demo: Pipeline | null;
  /** Draft PRs opened since the page was loaded. */
  drafts: number;
  toast: Toast | null;
  night: boolean;
  setNight: (on: boolean) => void;
  calm: boolean;
  setCalm: (on: boolean) => void;
  reload: () => void;
  setRepos: (update: (repos: Repo[]) => Repo[]) => void;
  decide: (approval: Approval, decision: Decision) => void;
  undo: () => void;
  notify: (toast: Omit<Toast, "id">) => void;
}

const Context = createContext<IrisContext | null>(null);

export function useIris() {
  const value = useContext(Context);
  if (!value) throw new Error("useIris must be used inside <IrisProvider>");
  return value;
}

const PLACES: Record<string, Place> = { "/approvals": "review", "/repos": "repos", "/dashboard": "health" };

export function IrisProvider({ children }: { children: ReactNode }) {
  const [engine] = useState(() => new WorldEngine());
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const signedIn = status === "authenticated";
  const githubId = session?.githubId;
  const name = session?.user?.name ?? session?.login ?? "";
  const email = session?.user?.email;

  const [userId, setUserId] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<Approval[] | null>(null);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [reposLoaded, setReposLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [pipeline, setPipeline] = useState<Pipeline>({ stage: "idle" });
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  const [drafts, setDrafts] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [night, setNight] = usePreference("iris_midnight");
  const [calmChoice, setCalm] = usePreference("iris_calm");
  const reduced = useReducedMotion();
  const calm = calmChoice ?? reduced;

  const demo = useSyncExternalStore(engine.subscribe, () => engine.getState().demo, () => null);
  const live = useMemo(() => describe(demo ?? pipeline), [demo, pipeline]);

  useEffect(() => engine.goTo(PLACES[pathname] ?? "home"), [engine, pathname]);
  useEffect(() => engine.setCalm(calm), [engine, calm]);
  useEffect(() => engine.setPipeline(pipeline), [engine, pipeline]);

  // ── who is asking ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!signedIn || !githubId) return;
    let current = true;
    resolveIrisUserId({ githubId, name, email })
      .then((id) => { if (current) { setUserId(id); setOffline(false); } })
      .catch(() => { if (current) setOffline(true); });
    return () => { current = false; };
  }, [signedIn, githubId, name, email, attempt]);

  // ── live data ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!userId || !signedIn) return;
    let current = true;
    const loadApprovals = () => api<Approval[]>("/approvals", { userId })
      .then((list) => { if (current) { setApprovals(list); setOffline(false); } })
      .catch(() => { if (current) setOffline(true); });
    const loadPipeline = () => api<Pipeline>("/pipeline/current", { userId })
      .then((p) => {
        if (!current) return;
        // Same answer, same object: nothing re-renders between changes.
        setPipeline((old) => (JSON.stringify(old) === JSON.stringify(p) ? old : p));
      })
      .catch(() => {}); // The approvals request already reports an unreachable server.
    api<Repo[]>("/repos", { userId })
      .then((list) => { if (current) { setRepos(list); setReposLoaded(true); } })
      .catch(() => {});
    loadApprovals();
    loadPipeline();
    const whenVisible = (fn: () => void) => () => { if (document.visibilityState === "visible") fn(); };
    const timers = [
      setInterval(whenVisible(loadApprovals), APPROVALS_EVERY),
      setInterval(whenVisible(loadPipeline), PIPELINE_EVERY),
    ];
    return () => { current = false; timers.forEach(clearInterval); };
  }, [userId, signedIn, attempt]);

  // ── toasts ─────────────────────────────────────────────────────────────
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const toastId = useRef(0);
  const notify = useCallback((next: Omit<Toast, "id">) => {
    clearTimeout(toastTimer.current);
    const id = ++toastId.current;
    setToast({ ...next, id });
    if (!next.undo) toastTimer.current = setTimeout(() => setToast(null), next.link || next.error ? 8000 : 3500);
  }, []);

  // ── decisions, with a moment to undo ───────────────────────────────────
  const pending = useRef<{ approval: Approval; decision: Decision; timer: ReturnType<typeof setTimeout> } | null>(null);

  const putBack = useCallback((id: string) => {
    setDecided((old) => new Set([...old].filter((x) => x !== id)));
  }, []);

  const send = useCallback(async () => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    clearTimeout(p.timer);
    try {
      const result = await api<{ prUrl?: string | null }>(`/approvals/${p.approval.id}/${p.decision}`, { userId, method: "POST" });
      if (p.decision === "approve" && result.prUrl) {
        setDrafts((n) => n + 1);
        engine.sendToGate();
        notify({ text: "Draft PR opened.", link: result.prUrl });
      } else {
        notify({ text: { approve: "Recorded. No PR was opened.", reject: "Rejection recorded.", "request-changes": "Changes requested." }[p.decision] });
      }
    } catch (error) {
      putBack(p.approval.id);
      notify({ text: `That didn’t go through, so the fix is back in your queue. ${(error as Error).message}`, error: true });
    }
  }, [engine, notify, putBack, userId]);

  const decide = useCallback((approval: Approval, decision: Decision) => {
    void send(); // A second decision confirms the first.
    const opensPr = approval.diagnosis.build.repo.autonomyLevel === "draft_pr_eligible";
    setDecided((old) => new Set(old).add(approval.id));
    notify({
      text: { approve: opensPr ? "Opening a draft PR" : "Marked as correct", reject: "Rejected. No PR opened.", "request-changes": "Changes requested" }[decision],
      undo: true,
    });
    pending.current = { approval, decision, timer: setTimeout(() => void send(), UNDO_MS) };
  }, [notify, send]);

  const undo = useCallback(() => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    putBack(p.approval.id);
    setToast(null);
    engine.say("Back on the pile.");
  }, [engine, putBack]);

  const open = useMemo(
    () => (signedIn ? approvals?.filter((a) => a.decision === "pending" && !decided.has(a.id)) ?? null : null),
    [signedIn, approvals, decided],
  );

  return (
    <Context.Provider
      value={{
        engine,
        auth: status === "loading" ? "loading" : signedIn ? "signedIn" : "signedOut",
        signedIn, name, userId,
        approvals: open,
        waiting: offline ? 0 : open?.length ?? 0,
        repos: signedIn ? repos : [],
        reposLoaded, offline, pipeline, live, demo, drafts, toast,
        night: night ?? false, setNight, calm, setCalm,
        reload: () => setAttempt((n) => n + 1),
        setRepos, decide, undo, notify,
      }}
    >
      <div className={calm ? "calm" : undefined}>{children}</div>
    </Context.Provider>
  );
}
