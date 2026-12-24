"use client";
import { useIris } from "./IrisProvider";

export function ToastBar() {
  const { toast, undo } = useIris();
  return (
    <div role="status" className="toast-slot">
      {toast && (
        <div key={toast.id} className={`toast ${toast.error ? "toast-error" : ""}`}>
          <span>{toast.text}</span>
          {toast.link && <a href={toast.link} target="_blank" rel="noreferrer">View on GitHub</a>}
          {toast.undo && <button onClick={undo}>Undo</button>}
          {toast.undo && <i className="toast-timer" aria-hidden="true" />}
        </div>
      )}
    </div>
  );
}
