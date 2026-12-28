/**
 * Mineral Moon — Tailwind CSS Theme Extension (v3 preset / JS reference)
 * For Tailwind v4 projects, use the `@theme inline` block documented in
 * `mineral-moon.css`.
 */
export const mineralMoonTheme = {
  colors: {
    moon: {
      void: "#09090B",
      sidebar: "#111215",
      obsidian: "#141518",
      panel: "#181A1F",
      slate: "#1E2026",
      silver: "#ECEEF2",
      lunar: "#EAECEF",
      bright: "#F0F2F5",
      crater: "#8C919B",
      "crater-dim": "#7B808A",
      copper: "#C96A36",
      rust: "#DF824D",
      oxide: "#8C3E21",
      amber: "#B86B43",
      ochre: "#DFAA76",
      cool: "#A9B4C2",
      comment: "#636873",
      "comment-aa": "#7E8490",
      success: "#76B38B",
      error: "#E06C65",
    },
  },
  borderColor: {
    "moon-subtle": "rgba(236, 238, 242, 0.10)",
    "moon-glow": "rgba(236, 238, 242, 0.12)",
    "moon-copper": "rgba(201, 106, 54, 0.45)",
  },
  fontFamily: {
    display: ['"Space Grotesk"', "Geist", "ui-sans-serif", "system-ui", "sans-serif"],
    sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
    mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
  },
  boxShadow: {
    "moon-card":
      "inset 0 1px 0 0 rgba(240, 242, 245, 0.08), 0 18px 42px -24px rgba(0, 0, 0, 0.85)",
    "moon-copper":
      "0 0 0 1px rgba(223, 130, 77, 0.35), 0 0 24px -4px rgba(201, 106, 54, 0.42)",
    "moon-halo": "0 0 80px 12px rgba(236, 238, 242, 0.10)",
  },
} as const;

export default mineralMoonTheme;
