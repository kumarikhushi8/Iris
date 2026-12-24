import type { Metadata } from "next";
import { Bagel_Fat_One, Figtree, JetBrains_Mono } from "next/font/google";
import { Header } from "@/components/Header";
import { ToastBar } from "@/components/ToastBar";
import { World } from "@/components/world/World";
import { Providers } from "./providers";
import "./globals.css";

const display = Bagel_Fat_One({ variable: "--font-display-face", weight: "400", subsets: ["latin"] });
const sans = Figtree({ variable: "--font-sans-face", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-mono-face", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Iris",
  description: "Iris reads your failing CI, finds the cause, and tests a fix in a sandbox. Nothing reaches your repo until you approve it.",
};

// The world lives in the layout so it survives navigation: moving between
// pages flies the camera instead of rebuilding the scene.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <Providers>
          <World />
          <Header />
          {children}
          <ToastBar />
        </Providers>
      </body>
    </html>
  );
}
