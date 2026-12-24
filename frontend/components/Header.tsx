"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { useIris } from "./IrisProvider";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/approvals", label: "Review" },
  { href: "/repos", label: "Repos" },
  { href: "/dashboard", label: "Health" },
];

export function Header() {
  const { signedIn, name, waiting, calm, setCalm } = useIris();
  const pathname = usePathname();

  return (
    <header className="header">
      <Link href="/" className="wordmark">Iris</Link>
      {signedIn && (
        <nav aria-label="Main" className="nav">
          {LINKS.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>
              {label}
              {href === "/approvals" && waiting > 0 && <span className="count">{waiting}</span>}
            </Link>
          ))}
        </nav>
      )}
      <div className="account">
        <button onClick={() => setCalm(!calm)} aria-pressed={calm}>Calm mode</button>
        {signedIn && <button onClick={() => signOut()} title={name ? `Signed in as ${name}` : undefined}>Sign out</button>}
      </div>
    </header>
  );
}
