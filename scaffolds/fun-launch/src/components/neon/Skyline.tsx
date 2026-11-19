// Original sunset + palms + skyline illustration, pure SVG.
export function Skyline({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1200 260" preserveAspectRatio="xMidYMax slice" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe36e" />
          <stop offset="0.55" stopColor="#ff9e3d" />
          <stop offset="1" stopColor="#ff2e88" />
        </linearGradient>
        <mask id="sunStripes">
          <rect width="1200" height="260" fill="white" />
          {[150, 168, 184, 198, 210, 220].map((y, i) => (
            <rect key={y} x="0" y={y} width="1200" height={3 + i} fill="black" />
          ))}
        </mask>
      </defs>
      <circle cx="600" cy="230" r="130" fill="url(#sun)" mask="url(#sunStripes)" />
      {/* skyline */}
      <path
        fill="#1a0b2e"
        d="M0 260V200h40v-30h30v40h25v-70h40v70h20v-45h35v45h30v-90h18v-14h14v14h18v90h28v-55h45v55h22v-35h30v35h40v-80h22v-20h20v20h22v80h30v-50h40v50h35v-110h14v-18h12v18h14v110h30v-60h38v60h25v-40h35v40h28v-75h40v75h30v-45h35v45h30v-60h40v60H1200v60Z"
      />
      {/* windows */}
      <g fill="#ff2e88" opacity="0.55">
        {Array.from({ length: 40 }).map((_, i) => (
          <rect key={i} x={30 + ((i * 97) % 1140)} y={180 + ((i * 37) % 60)} width="4" height="6" />
        ))}
      </g>
      {/* palms */}
      {[
        { x: 120, s: 1 },
        { x: 210, s: 0.75 },
        { x: 1000, s: 0.9 },
        { x: 1095, s: 1.1 },
      ].map(({ x, s }) => (
        <g key={x} transform={`translate(${x} 260) scale(${s})`} fill="#0d071a">
          <path d="M-4 0 C-2 -60 4 -120 10 -170 L16 -170 C10 -120 6 -60 6 0 Z" />
          <path d="M13 -170 C-20 -185 -60 -175 -85 -150 C-55 -165 -25 -168 13 -165Z" />
          <path d="M13 -170 C40 -190 85 -185 105 -160 C75 -172 45 -172 13 -165Z" />
          <path d="M13 -172 C0 -205 -30 -225 -60 -228 C-30 -212 -10 -195 11 -168Z" />
          <path d="M13 -172 C30 -208 60 -222 90 -220 C60 -208 35 -192 15 -168Z" />
          <path d="M13 -170 C-10 -160 -40 -130 -50 -100 C-28 -128 -8 -150 13 -165Z" />
          <path d="M13 -170 C38 -160 62 -132 70 -104 C50 -130 32 -150 13 -165Z" />
        </g>
      ))}
    </svg>
  );
}
