"use client";
import { signIn } from "next-auth/react";
import { usePathname } from "next/navigation";

export function SignInPrompt({ title, children }: { title: string; children: string }) {
  const callbackUrl = usePathname();
  return (
    <main className="page">
      <h1>{title}</h1>
      <div className="panel narrow">
        <p>{children}</p>
        <button className="btn btn-main" onClick={() => signIn("github", { callbackUrl })}>Sign in with GitHub</button>
      </div>
    </main>
  );
}
