import type { Metadata } from "next";
import {
  Chakra_Petch,
  Fira_Code,
  Hanken_Grotesk,
  JetBrains_Mono,
  Martian_Mono,
  Public_Sans,
  Spectral,
  Unbounded,
} from "next/font/google";
import "./concepts.css";

const chakraPetch = Chakra_Petch({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-chakra",
});

const publicSans = Public_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-public",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jbmono",
});

const spectral = Spectral({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-spectral",
});

const martianMono = Martian_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-martian",
});

const unbounded = Unbounded({
  subsets: ["latin"],
  weight: ["500", "700", "900"],
  variable: "--font-unbounded",
});

const hankenGrotesk = Hanken_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-hanken",
});

const firaCode = Fira_Code({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-fira",
});

export const metadata: Metadata = {
  title: "GeoAudit · 3D Design Concepts (A / B / C)",
  description: "The government says it built it. Space says otherwise.",
};

export default function ConceptsLayout({ children }: { children: React.ReactNode }) {
  const fontVars = [
    chakraPetch.variable,
    publicSans.variable,
    jetbrainsMono.variable,
    spectral.variable,
    martianMono.variable,
    unbounded.variable,
    hankenGrotesk.variable,
    firaCode.variable,
  ].join(" ");

  return <div className={`${fontVars} concepts-root`}>{children}</div>;
}
