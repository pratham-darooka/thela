"use client";

import { Theme } from "@astryxdesign/core/theme";
import type { ReactNode } from "react";
import { defaultThemeSlug, themes } from "@/astryx-themes";

/** Wrap the app in the generated Thela Astryx theme. Follows the OS color mode. */
export function Providers({ children }: { children: ReactNode }) {
  return <Theme theme={themes[defaultThemeSlug]}>{children}</Theme>;
}
