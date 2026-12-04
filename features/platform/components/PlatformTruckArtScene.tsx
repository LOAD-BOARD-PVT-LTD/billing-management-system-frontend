'use client';

import { motion, useReducedMotion } from 'framer-motion';

import { cn } from '@/utils/cn';

export interface PlatformTruckArtSceneProps {
  variant: 'hero' | 'banner';
  className?: string;
}

const ROUTE_CITIES = [
  { x: 78, y: 84, label: 'Kathmandu' },
  { x: 205, y: 54, label: 'Chitwan' },
  { x: 358, y: 74, label: 'Hetauda' },
  { x: 492, y: 48, label: 'Birgunj' },
] as const;

export function PlatformTruckArtScene({ variant, className }: PlatformTruckArtSceneProps) {
  const reduceMotion = useReducedMotion();

  if (variant === 'banner') {
    return (
      <div
        className={cn(
          'relative overflow-hidden rounded-xl border border-[#EA5A29]/25 bg-[#111215]/95 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
          className,
        )}
        aria-hidden="true"
      >
        <div className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-[#EA5A29]/20 blur-2xl" />
        <svg viewBox="0 0 460 128" className="h-28 w-full" fill="none">
          <defs>
            <linearGradient id="bannerGlow" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#EA5A29" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#111215" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="bannerBeam" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#F78254" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#EA5A29" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Geometric horizon rings & highway hills */}
          <circle cx="378" cy="48" r="34" fill="url(#bannerGlow)" />
          <path
            d="M0 92L64 62L122 82L198 46L282 78L356 44L460 88V104H0V92Z"
            fill="#1B1D24"
          />
          <path
            d="M42 36C125 14 235 16 320 42C368 56 408 38 438 22"
            stroke="#EA5A29"
            strokeOpacity="0.55"
            strokeWidth="1.5"
            strokeDasharray="6 6"
            className={!reduceMotion ? 'animate-lodbod-route' : undefined}
          />
          <circle cx="96" cy="27" r="3" fill="#EA5A29" />
          <circle cx="242" cy="24" r="3" fill="#F78254" />
          <circle cx="404" cy="36" r="3.5" fill="#EA5A29" />

          {/* Highway deck */}
          <rect x="0" y="96" width="460" height="32" fill="#09090B" />
          <rect x="0" y="96" width="460" height="2" fill="#EA5A29" fillOpacity="0.6" />
          <g className={!reduceMotion ? 'animate-lodbod-road' : undefined}>
            {Array.from({ length: 14 }).map((_, index) => (
              <rect
                key={index}
                x={index * 40}
                y="110"
                width="20"
                height="3"
                rx="1.5"
                fill="#FFFFFF"
                fillOpacity="0.35"
              />
            ))}
          </g>

          {/* Animated geometric freight truck */}
          <g className={!reduceMotion ? 'animate-lodbod-glide' : undefined}>
            <g className={!reduceMotion ? 'animate-lodbod-bob' : undefined}>
              {/* Headlight beam */}
              <polygon points="318,74 422,58 422,94 318,86" fill="url(#bannerBeam)" />

              {/* Orange cargo container with modern diagonal geometric stripe art */}
              <rect x="136" y="42" width="118" height="44" rx="5" fill="#EA5A29" />
              <path d="M136 66L172 42H192L152 86H136V66Z" fill="#CE4522" />
              <path d="M174 86L212 42H226L188 86H174Z" fill="#111215" fillOpacity="0.88" />
              <text
                x="204"
                y="67"
                fill="#FFFFFF"
                fontSize="10"
                fontWeight="800"
                letterSpacing="1.6"
              >
                LODBOD
              </text>

              {/* Trailer chassis */}
              <rect x="132" y="85" width="184" height="5" rx="2.5" fill="#27272A" />

              {/* Black aero tractor cab */}
              <path
                d="M258 50H293C298 50 302.5 52.7 305 57L318 76V88H258V50Z"
                fill="#111215"
                stroke="#EA5A29"
                strokeWidth="1.5"
              />
              <path d="M266 56H291L303 73H266V56Z" fill="#FFF6F0" fillOpacity="0.92" />
              <rect x="313" y="75" width="6" height="5" rx="1.5" fill="#F78254" />
              <path d="M254 46H290" stroke="#EA5A29" strokeWidth="2.5" strokeLinecap="round" />

              {/* Wheels */}
              {[162, 224, 290].map((cx) => (
                <g
                  key={cx}
                  className={!reduceMotion ? 'animate-lodbod-wheel' : undefined}
                  style={{ transformOrigin: `${cx}px 91px` }}
                >
                  <circle cx={cx} cy="91" r="8.5" fill="#0B0B0D" stroke="#FFFFFF" strokeWidth="1.8" />
                  <circle cx={cx} cy="91" r="4" fill="#EA5A29" />
                  <line x1={cx - 4} y1="91" x2={cx + 4} y2="91" stroke="#0B0B0D" strokeWidth="1.4" />
                  <line x1={cx} y1="87" x2={cx} y2="95" stroke="#0B0B0D" strokeWidth="1.4" />
                </g>
              ))}
            </g>
          </g>
        </svg>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-2xl border border-white/10 bg-[#111215] p-4 shadow-[0_24px_60px_rgba(0,0,0,0.45)]',
        className,
      )}
    >
      {/* Layered modern-art background glow */}
      <div className="pointer-events-none absolute -left-12 top-0 h-44 w-44 rounded-full bg-[#EA5A29]/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-12 right-0 h-48 w-48 rounded-full bg-[#F78254]/15 blur-3xl" />

      <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-neutral-300">
        <span className="inline-flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#EA5A29] shadow-[0_0_10px_#EA5A29]" />
          Nepal Freight &amp; Sangh Corridor
        </span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-orange-300/90">
          Live Fleet Grid
        </span>
      </div>

      <motion.svg
        viewBox="0 0 560 230"
        className="h-auto w-full"
        fill="none"
        initial={reduceMotion ? undefined : { opacity: 0.9, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        aria-label="Modern animated truck art showing Lodbod freight corridor"
      >
        <defs>
          <linearGradient id="heroSun" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#EA5A29" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#EA5A29" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id="heroBeam" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#FFF6F0" stopOpacity="0.52" />
            <stop offset="100%" stopColor="#EA5A29" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="heroGrid" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#EA5A29" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {/* Subtle geometric telemetry grid */}
        <path
          d="M0 40H560M0 80H560M0 120H560M110 0V168M220 0V168M330 0V168M440 0V168"
          stroke="url(#heroGrid)"
          strokeWidth="1"
        />

        {/* Modern geometric orange sun */}
        <circle cx="430" cy="78" r="48" fill="url(#heroSun)" />
        <circle cx="430" cy="78" r="64" stroke="#EA5A29" strokeOpacity="0.25" strokeDasharray="4 6" />

        {/* Parallax geometric clouds */}
        <g className={!reduceMotion ? 'animate-lodbod-drift' : undefined} opacity="0.55">
          <rect x="64" y="28" width="54" height="10" rx="5" fill="#27272A" />
          <rect x="86" y="20" width="28" height="8" rx="4" fill="#3F3F46" />
          <rect x="282" y="24" width="66" height="10" rx="5" fill="#27272A" />
        </g>

        {/* Himalayan angular skyline silhouettes */}
        <path
          d="M0 156L72 104L142 134L224 88L298 132L376 92L464 134L560 98V172H0V156Z"
          fill="#18181B"
        />
        <path
          d="M0 166L92 128L178 152L254 114L344 150L438 118L560 154V172H0V166Z"
          fill="#202127"
        />

        {/* Animated freight route telemetry arc across cities */}
        <path
          d="M78 84C122 50 162 44 205 54C256 66 306 86 358 74C406 62 446 42 492 48"
          stroke="#EA5A29"
          strokeWidth="2"
          strokeDasharray="8 6"
          className={!reduceMotion ? 'animate-lodbod-route' : undefined}
        />
        {ROUTE_CITIES.map((city) => (
          <g key={city.label}>
            <circle cx={city.x} cy={city.y} r="7" fill="#EA5A29" fillOpacity="0.22" />
            <circle cx={city.x} cy={city.y} r="3.5" fill="#EA5A29" stroke="#FFFFFF" strokeWidth="1.2" />
            <text
              x={city.x}
              y={city.y - 12}
              textAnchor="middle"
              fill="#D4D4D8"
              fontSize="9"
              fontWeight="600"
            >
              {city.label}
            </text>
          </g>
        ))}

        {/* Highway asphalt and animated moving lane dashes */}
        <rect x="0" y="168" width="560" height="62" fill="#09090B" />
        <rect x="0" y="168" width="560" height="2.5" fill="#EA5A29" />
        <g className={!reduceMotion ? 'animate-lodbod-road' : undefined}>
          {Array.from({ length: 16 }).map((_, index) => (
            <rect
              key={index}
              x={index * 45}
              y="196"
              width="24"
              height="4"
              rx="2"
              fill="#FFFFFF"
              fillOpacity="0.4"
            />
          ))}
        </g>

        {/* Stylized modern-art orange & black truck */}
        <g className={!reduceMotion ? 'animate-lodbod-bob' : undefined}>
          {/* Shadow under truck */}
          <ellipse cx="268" cy="182" rx="146" ry="7" fill="#000000" fillOpacity="0.7" />

          {/* Glowing headlight beam */}
          <polygon points="396,142 544,118 544,172 396,158" fill="url(#heroBeam)" />

          {/* Orange modern-art cargo box */}
          <rect x="120" y="88" width="186" height="74" rx="8" fill="#EA5A29" />
          {/* Geometric diagonal art ribbons */}
          <path d="M120 124L174 88H206L146 162H120V124Z" fill="#CE4522" />
          <path d="M168 162L224 88H246L190 162H168Z" fill="#111215" fillOpacity="0.9" />
          <path d="M214 162L254 110H268L228 162H214Z" fill="#FFF6F0" fillOpacity="0.22" />

          {/* Wordmark on container */}
          <text
            x="248"
            y="128"
            fill="#FFFFFF"
            fontSize="16"
            fontWeight="900"
            letterSpacing="2.5"
          >
            LODBOD
          </text>
          <text
            x="249"
            y="142"
            fill="#FFF6F0"
            fillOpacity="0.88"
            fontSize="7.5"
            fontWeight="700"
            letterSpacing="1.8"
          >
            SAAS CONTROL
          </text>

          {/* Heavy black steel frame rail */}
          <rect x="114" y="160" width="280" height="8" rx="3" fill="#18181B" stroke="#27272A" strokeWidth="1" />
          <rect x="304" y="138" width="8" height="22" fill="#EA5A29" />

          {/* Carbon black aerodynamic cab */}
          <path
            d="M312 100H362C370 100 377 104 381 111L398 140V164H312V100Z"
            fill="#111215"
            stroke="#EA5A29"
            strokeWidth="2"
          />
          {/* Cab orange roof fairing */}
          <path d="M312 96H358L372 104H312V96Z" fill="#EA5A29" />
          {/* Windshield */}
          <path d="M324 109H359L377 136H324V109Z" fill="#FFF6F0" />
          <path d="M332 109H346L336 136H324L332 109Z" fill="#FDE0D2" fillOpacity="0.55" />
          {/* Door accent & grille */}
          <rect x="324" y="142" width="38" height="4" rx="2" fill="#EA5A29" />
          <rect x="392" y="143" width="8" height="7" rx="2" fill="#F78254" />
          <rect x="389" y="152" width="9" height="8" rx="2" fill="#27272A" />

          {/* Four spinning wheels with spoke geometry */}
          {[156, 202, 276, 362].map((cx) => (
            <g
              key={cx}
              className={!reduceMotion ? 'animate-lodbod-wheel' : undefined}
              style={{ transformOrigin: `${cx}px 171px` }}
            >
              <circle cx={cx} cy="171" r="14" fill="#0B0B0D" stroke="#FFFFFF" strokeWidth="2.4" />
              <circle cx={cx} cy="171" r="6.5" fill="#EA5A29" />
              <line x1={cx - 6.5} y1="171" x2={cx + 6.5} y2="171" stroke="#111215" strokeWidth="2" />
              <line x1={cx} y1="164.5" x2={cx} y2="177.5" stroke="#111215" strokeWidth="2" />
              <circle cx={cx} cy="171" r="2.2" fill="#111215" />
            </g>
          ))}
        </g>
      </motion.svg>
    </div>
  );
}
