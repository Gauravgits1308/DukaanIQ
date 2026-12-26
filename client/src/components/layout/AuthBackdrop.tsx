/**
 * Subtle full-viewport geometric backdrop matching the approved Google Stitch
 * Auth & Onboarding screens (dot matrix, soft Forest Green/Saffron curves,
 * circular arcs, and delicate retail line-art motifs).
 */
export function AuthBackdrop() {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      <svg
        className="h-full w-full"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id="dq-dot-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1" className="fill-primary" fillOpacity="0.08" />
          </pattern>
        </defs>

        <rect width="1440" height="900" fill="url(#dq-dot-grid)" />

        <path
          d="M-120 -60 C180 -40 320 120 260 320 C210 485 -20 520 -120 440 Z"
          className="fill-primary"
          fillOpacity="0.045"
        />
        <path
          d="M-60 940 C160 780 420 820 620 940 Z"
          className="fill-saffron"
          fillOpacity="0.055"
        />
        <path
          d="M1560 920 C1280 960 1120 760 1190 540 C1250 350 1430 330 1560 410 Z"
          className="fill-primary"
          fillOpacity="0.05"
        />
        <path
          d="M1120 -80 C1240 120 1420 160 1520 80 L1520 -80 Z"
          className="fill-saffron"
          fillOpacity="0.05"
        />

        <circle
          cx="1320"
          cy="180"
          r="240"
          className="stroke-primary"
          strokeOpacity="0.07"
          strokeWidth="1.5"
        />
        <circle
          cx="1320"
          cy="180"
          r="310"
          className="stroke-primary"
          strokeOpacity="0.045"
          strokeWidth="1"
          strokeDasharray="6 8"
        />
        <circle
          cx="110"
          cy="760"
          r="220"
          className="stroke-saffron"
          strokeOpacity="0.08"
          strokeWidth="1.5"
        />
        <path
          d="M-80 280 Q340 160 720 300 T1520 240"
          className="stroke-primary"
          strokeOpacity="0.055"
          strokeWidth="1.25"
          fill="none"
        />
        <path
          d="M-80 650 Q420 760 860 610 T1520 690"
          className="stroke-primary"
          strokeOpacity="0.045"
          strokeWidth="1.25"
          fill="none"
        />

        <g
          transform="translate(1315, 115) rotate(12)"
          className="stroke-primary"
          strokeOpacity="0.08"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="6" y="0" width="28" height="7" rx="2" />
          <rect x="2" y="10" width="36" height="44" rx="6" />
          <line x1="10" y1="24" x2="30" y2="24" />
          <line x1="10" y1="32" x2="24" y2="32" />
        </g>

        <g
          transform="translate(56, 735) rotate(-10)"
          className="stroke-primary"
          strokeOpacity="0.08"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 18 H46 L41 40 H11 Z" />
          <path d="M16 18 L22 6" />
          <path d="M36 18 L30 6" />
          <line x1="18" y1="26" x2="18" y2="34" />
          <line x1="26" y1="26" x2="26" y2="34" />
          <line x1="34" y1="26" x2="34" y2="34" />
        </g>

        <g
          transform="translate(1355, 760) rotate(-18)"
          className="stroke-saffron"
          strokeOpacity="0.09"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 44 C18 24 28 10 42 4 C38 22 30 34 18 44 Z" />
          <path d="M18 44 C10 30 6 18 8 6 C18 14 22 26 18 44 Z" />
        </g>
      </svg>
    </div>
  );
}
