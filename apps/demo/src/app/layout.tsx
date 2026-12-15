import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "voice-kiosk demo · Voice ordering for restaurant kiosks",
  description: "Open voice ordering layer for restaurant kiosks. Speak an order, confirm on screen, send it to the POS.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-[#f4eee4] text-stone-900 antialiased dark:bg-[#120f0c] dark:text-stone-100">
        {children}
      </body>
    </html>
  );
}
