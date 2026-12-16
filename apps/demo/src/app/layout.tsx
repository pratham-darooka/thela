import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Providers } from "./providers";

function siteUrl(): URL {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return new URL(explicit);
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
  if (vercel) return new URL(`https://${vercel}`);
  return new URL("http://localhost:3000");
}

const DESCRIPTION =
  "The open-source voice layer for restaurant kiosks. Guests speak or type an order. The order builds live on screen and goes to the POS.";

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
    title: "Thela · Voice ordering for restaurant kiosks",
    description: DESCRIPTION,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "Thela · Voice ordering for restaurant kiosks",
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5efe5" },
    { media: "(prefers-color-scheme: dark)", color: "#14110f" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
