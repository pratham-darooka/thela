import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Fraunces, Hanken_Grotesk, Space_Mono } from "next/font/google";
import type { ReactNode } from "react";

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
});
const hanken = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-hanken",
  display: "swap",
});
const spaceMono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-space-mono",
  display: "swap",
});

function siteUrl(): URL {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return new URL(explicit);
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  if (vercel) return new URL(`https://${vercel}`);
  return new URL("http://localhost:3000");
}

const DESCRIPTION =
  "A small coffee counter and live demo of Thela, the open-source voice ordering layer. Five drinks, real customisations, one slip that prints as you speak.";

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  applicationName: "Thela Coffee",
  title: {
    default: "Thela Coffee · Coffee, ordered out loud.",
    template: "%s · Thela Coffee",
  },
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "Thela Coffee",
    title: "Thela Coffee · Coffee, ordered out loud.",
    description: DESCRIPTION,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "Thela Coffee · Coffee, ordered out loud.",
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: "#1b1410",
  colorScheme: "light",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${hanken.variable} ${spaceMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
