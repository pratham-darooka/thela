import { defineTheme } from "@astryxdesign/core/theme";
import { stoneTheme } from "@astryxdesign/theme-stone/built";

/**
 * Thela theme: warm paper, ink text, and a saffron accent, extended from Stone.
 * Light and dark values are [light, dark] tuples. Use tokens, never raw colors.
 */
export const thelaTheme = defineTheme({
  name: "thela",
  extends: stoneTheme,
  tokens: {
    "--color-accent": ["#C2410C", "#FB923C"],
    "--color-on-accent": ["#FFF9F2", "#1C1917"],
    "--color-text-accent": ["#B23A0C", "#FDBA74"],
    "--color-icon-accent": ["#C2410C", "#FDBA74"],
    "--color-accent-muted": ["#C2410C1A", "#FB923C2B"],
    "--color-background-body": ["#F5EFE5", "#14110F"],
    "--color-background-surface": ["#FFFCF6", "#1E1A17"],
    "--color-background-card": ["#FFFCF6", "#1E1A17"],
    "--color-background-popover": ["#FFFCF6", "#26211D"],
    "--color-background-muted": ["#EDE5D7", "#2A241F"],
    "--color-text-primary": ["#1C1917", "#F5EFE6"],
    "--color-text-secondary": ["#57534E", "#B8AEA1"],
    "--color-border": ["#E6DDCE", "#352E28"],
    "--color-border-emphasized": ["#C9BCA8", "#544B42"],
    "--color-border-control": ["#9A8B78", "#8D8175"],
    "--radius-container": "1rem",
    "--radius-element": "0.625rem",
    "--radius-page": "1.75rem",
  },
});
