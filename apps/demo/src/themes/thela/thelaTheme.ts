import { defineTheme } from "@astryxdesign/core/theme";
import { stoneTheme } from "@astryxdesign/theme-stone/built";

/**
 * Thela theme: neo-Swiss editorial system.
 * Porcelain paper, ink type, one electric cobalt accent, and marigold only as a brand signal.
 * Sharp radii, flat surfaces, and one neutral grotesque (Figtree) with mono for labels and numbers.
 * Light and dark values are [light, dark] tuples. Use tokens, never raw colors.
 */
export const thelaTheme = defineTheme({
  name: "thela",
  extends: stoneTheme,
  tokens: {
    "--font-family-heading":
      'Figtree, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',

    "--color-accent": ["#2447E5", "#8AA4FF"],
    "--color-on-accent": ["#FFFFFF", "#070B18"],
    "--color-text-accent": ["#1B36B8", "#A9BBFF"],
    "--color-icon-accent": ["#2447E5", "#A9BBFF"],
    "--color-accent-muted": ["#2447E514", "#8AA4FF1F"],

    "--color-background-body": ["#F3F2EE", "#090B10"],
    "--color-background-surface": ["#FFFFFF", "#10131A"],
    "--color-background-card": ["#FFFFFF", "#10131A"],
    "--color-background-popover": ["#FFFFFF", "#151924"],
    "--color-background-muted": ["#EAE9E4", "#181C26"],

    "--color-text-primary": ["#0E0F12", "#F4F5F7"],
    "--color-text-secondary": ["#55575F", "#A7AFBD"],

    "--color-overlay": ["#0E0F1266", "#03050AB8"],

    "--color-border": ["#DEDDD7", "#242A36"],
    "--color-border-emphasized": ["#9B9B94", "#3F4758"],
    "--color-border-control": ["#73736D", "#7D879C"],

    "--color-success": ["#0E7A55", "#4ADE9E"],
    "--color-success-muted": ["#DDF3E9", "#123328"],
    "--color-on-success": ["#FFFFFF", "#052E1F"],
    "--color-on-success-muted": ["#0A4F37", "#B9F5D9"],
    "--color-text-success": ["#0B6B48", "#6EE7B7"],
    "--color-border-success": ["#68B79B", "#2E6E57"],

    "--color-error": ["#C2281D", "#FF8A80"],
    "--color-error-muted": ["#FCE5E2", "#3A1716"],
    "--color-on-error": ["#FFFFFF", "#3B0A06"],
    "--color-on-error-muted": ["#8F1D15", "#FFC9C4"],
    "--color-text-error": ["#B42318", "#FF9E96"],
    "--color-border-error": ["#D98C84", "#7A3B36"],

    "--color-warning": ["#9A6400", "#FFC857"],
    "--color-warning-muted": ["#FBEFD2", "#332812"],
    "--color-on-warning": ["#FFFFFF", "#2E1F00"],
    "--color-on-warning-muted": ["#6B4600", "#FFE3A3"],
    "--color-text-warning": ["#8A5800", "#FFD166"],
    "--color-border-warning": ["#CBA354", "#6D5926"],

    "--color-info": ["#2447E5", "#8AA4FF"],
    "--color-info-muted": ["#E6EAFF", "#18203A"],
    "--color-on-info": ["#FFFFFF", "#081126"],
    "--color-on-info-muted": ["#1B36B8", "#C7D3FF"],
    "--color-text-info": ["#1B36B8", "#A9BBFF"],
    "--color-border-info": ["#9AAAE6", "#3E4A6B"],

    "--radius-container": "0.5rem",
    "--radius-element": "0.375rem",
    "--radius-page": "0.75rem",
  },
  localTokens: {
    "--color-line-bold": ["#0E0F12", "#4A5468"],
    "--color-brand-sun": ["#D98A0B", "#FFBE5C"],
  },
});
