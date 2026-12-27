import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Allura, Geist, Onest, Space_Mono } from "next/font/google";
import type { ReactNode } from "react";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const onest = Onest({ subsets: ["latin"], variable: "--font-onest", display: "swap" });
const spaceMono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-space-mono",
  display: "swap",
});
const allura = Allura({ subsets: ["latin"], weight: "400", variable: "--font-allura", display: "swap" });

function siteUrl(): URL {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return new URL(explicit);
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  if (vercel) return new URL(`https://${vercel}`);
  return new URL("http://localhost:3000");
}

const DESCRIPTION =
  "The open-source voice layer for restaurant kiosks. Say it once. Watch the order build on one live order pad and one live order slip.";

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  applicationName: "Thela",
  title: {
    default: "Thela · Voice ordering for restaurant kiosks",
    template: "%s · Thela",
  },
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "Thela",
    title: "Thela · Say it once. Watch the order build.",
    description: DESCRIPTION,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "Thela · Say it once. Watch the order build.",
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: "#070707",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${onest.variable} ${spaceMono.variable} ${allura.variable}`}>
      <body>{children}</body>
    </html>
  );
}
