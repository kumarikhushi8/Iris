"use client";
import { SessionProvider } from "next-auth/react";
import { IrisProvider } from "@/components/IrisProvider";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <IrisProvider>{children}</IrisProvider>
    </SessionProvider>
  );
}
