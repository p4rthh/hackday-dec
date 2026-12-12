import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
import Link from "next/link";

import Logo from "@/components/Logo";
import WarmService from "@/components/WarmService";

import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

const serif = Newsreader({ subsets: ["latin"], style: ["normal", "italic"], axes: ["opsz"], variable: "--font-serif" });
const sans = Geist({ subsets: ["latin"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "GeoAudit",
  description: "Public-works claims checked against satellite imagery and terrain.",
};

export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <header className="bar">
          <Link className="brand" href="/">
            <Logo />
            GeoAudit
          </Link>
          <nav>
            <Link href="/audit">Audit desk</Link>
          </nav>
        </header>
        {children}
        <WarmService />
      </body>
    </html>
  );
}
