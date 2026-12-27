/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#F2F4F7",
        panel: "#FFFFFF",
        hairline: "#E5E7EB",
        stadium: "#006B54",
        stadiumDark: "#004D3C",
        liveDot: "#00E676",
        ink: "#111827",
        muted: "#4B5563",
        wicket: "#DC2626",
        four: "#2563EB",
        six: "#7C3AED",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      keyframes: {
        "score-pop": {
          "0%": { transform: "scale(1)" },
          "40%": { transform: "scale(1.05)" },
          "100%": { transform: "scale(1)" },
        },
        "ball-arrive": {
          "0%": { backgroundColor: "#ECFDF5", opacity: "0.7" },
          "100%": { backgroundColor: "#FFFFFF", opacity: "1" },
        },
      },
      animation: {
        "score-pop": "score-pop 320ms ease-out",
        "ball-arrive": "ball-arrive 900ms ease-out",
      },
    },
  },
  plugins: [],
};
