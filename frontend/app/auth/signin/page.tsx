"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn, useSession } from "next-auth/react";
import { Suspense, useEffect } from "react";

// NextAuth sends people here with ?callbackUrl= and, after a failure, ?error=.
const ERRORS: Record<string, string> = {
  OAuthSignin: "Couldn’t start the GitHub sign-in. Try again.",
  OAuthCallback: "GitHub sent back something unexpected. Try again.",
  OAuthCreateAccount: "Couldn’t create your account. Try again.",
};

export default function SignInPage() {
  return <Suspense><SignIn /></Suspense>;
}

function SignIn() {
  const { status } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const callbackUrl = params.get("callbackUrl") ?? "/";
  const error = params.get("error");

  useEffect(() => {
    if (status === "authenticated") router.replace(callbackUrl);
  }, [status, callbackUrl, router]);

  return (
    <main className="page">
      <h1>Sign in to Iris</h1>
      <div className="panel narrow">
        {error && <p className="error" role="alert">{ERRORS[error] ?? "Sign-in didn’t finish. Try again."}</p>}
        <p>Iris uses your GitHub account. You choose which repos it can see, and you can remove it from GitHub’s settings at any time.</p>
        <button className="btn btn-main" onClick={() => signIn("github", { callbackUrl })} disabled={status === "loading"}>
          Continue with GitHub
        </button>
      </div>
    </main>
  );
}
