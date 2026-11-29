/* Relay's illustrations: the logo and the three characters (Jarvis, Cody, you).
   Plain SVG so they stay sharp at any size and never fail to load. */

type P = { size?: number; className?: string; title?: string };

export function RelayLogo({ size = 48, className, title = "Relay" }: P) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} role="img" aria-label={title}>
      <defs>
        <linearGradient id="rl-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e07a5f" />
          <stop offset="1" stopColor="#b8452f" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" rx="15" fill="url(#rl-bg)" />
      {/* open notebook */}
      <path d="M12 22c6-3 13-3 20 1v25c-7-4-14-4-20-1z" fill="#f6f3ee" />
      <path d="M52 22c-6-3-13-3-20 1v25c7-4 14-4 20-1z" fill="#efe7da" />
      <path d="M32 23v25" stroke="#c8553d" strokeOpacity=".35" strokeWidth="1.2" />
      {/* the relay: two voices joined by an arc */}
      <path d="M21 30c3-11 19-11 22 0" fill="none" stroke="#f6f3ee" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="21" cy="32" r="5" fill="#10a37f" stroke="#f6f3ee" strokeWidth="2" />
      <circle cx="43" cy="32" r="5" fill="#c8553d" stroke="#f6f3ee" strokeWidth="2" />
      <path d="M17 40h8M17 44h6M39 40h8M41 44h6" stroke="#c9bba5" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Jarvis: a tidy business robot with a bow tie and clipboard. */
export function JarvisArt({ size = 120, className, title = "Jarvis" }: P) {
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={className} role="img" aria-label={title}>
      <circle cx="100" cy="104" r="92" fill="var(--jarvis-soft, #e3f5ef)" />
      {/* antenna */}
      <path d="M100 30v18" stroke="#0d8a6b" strokeWidth="5" strokeLinecap="round" />
      <circle cx="100" cy="27" r="7" fill="#10a37f" />
      {/* head */}
      <rect x="54" y="46" width="92" height="74" rx="30" fill="#10a37f" />
      <rect x="66" y="58" width="68" height="46" rx="20" fill="#f4fbf8" />
      <ellipse cx="86" cy="80" rx="7" ry="9" fill="#123b30" />
      <ellipse cx="114" cy="80" rx="7" ry="9" fill="#123b30" />
      <circle cx="88.5" cy="76.5" r="2.4" fill="#fff" />
      <circle cx="116.5" cy="76.5" r="2.4" fill="#fff" />
      <path d="M90 94c6 5 14 5 20 0" fill="none" stroke="#123b30" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="74" cy="92" r="4" fill="#ffb3a1" opacity=".7" />
      <circle cx="126" cy="92" r="4" fill="#ffb3a1" opacity=".7" />
      <rect x="44" y="72" width="12" height="22" rx="6" fill="#0d8a6b" />
      <rect x="144" y="72" width="12" height="22" rx="6" fill="#0d8a6b" />
      {/* body and suit */}
      <path d="M60 196c0-36 18-64 40-64s40 28 40 64z" fill="#1d1c1a" />
      <path d="M86 134l14 22 14-22z" fill="#f4fbf8" />
      {/* bow tie */}
      <path d="M100 140l-14-8v16zM100 140l14-8v16z" fill="#c8553d" />
      <circle cx="100" cy="140" r="4" fill="#a63f2b" />
      {/* clipboard */}
      <g transform="rotate(-8 150 168)">
        <rect x="132" y="146" width="38" height="48" rx="5" fill="#d8b47a" />
        <rect x="137" y="153" width="28" height="36" rx="3" fill="#fff" />
        <rect x="143" y="142" width="16" height="8" rx="3" fill="#8a6a3b" />
        <path d="M141 162h20M141 170h20M141 178h13" stroke="#10a37f" strokeWidth="2.6" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** Cody: a friendly coder robot with headphones and a laptop. */
export function CodyArt({ size = 120, className, title = "Cody" }: P) {
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={className} role="img" aria-label={title}>
      <circle cx="100" cy="104" r="92" fill="var(--cody-soft, #fbe9e4)" />
      {/* headphones band */}
      <path d="M52 92c0-36 22-58 48-58s48 22 48 58" fill="none" stroke="#1d1c1a" strokeWidth="8" strokeLinecap="round" />
      {/* head */}
      <rect x="58" y="48" width="84" height="76" rx="34" fill="#c8553d" />
      <rect x="70" y="62" width="60" height="46" rx="20" fill="#fff6f2" />
      {/* happy eyes */}
      <path d="M82 84c3-6 9-6 12 0M106 84c3-6 9-6 12 0" fill="none" stroke="#3a1a12" strokeWidth="4" strokeLinecap="round" />
      <path d="M90 96c6 6 14 6 20 0" fill="none" stroke="#3a1a12" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="78" cy="96" r="4" fill="#ff9d86" opacity=".75" />
      <circle cx="122" cy="96" r="4" fill="#ff9d86" opacity=".75" />
      {/* ear cups */}
      <rect x="42" y="78" width="20" height="32" rx="10" fill="#1d1c1a" />
      <rect x="138" y="78" width="20" height="32" rx="10" fill="#1d1c1a" />
      <path d="M52 108c0 14 10 20 24 20" fill="none" stroke="#1d1c1a" strokeWidth="4" strokeLinecap="round" />
      <circle cx="78" cy="128" r="4" fill="#1d1c1a" />
      {/* spark on the forehead */}
      <path d="M100 50l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" fill="#f6f3ee" />
      {/* body */}
      <path d="M62 196c0-34 17-60 38-60s38 26 38 60z" fill="#a63f2b" />
      {/* laptop */}
      <path d="M50 160h100l10 30H40z" fill="#3b3935" />
      <rect x="58" y="134" width="84" height="28" rx="5" fill="#2a2825" />
      <path d="M86 142l-8 6 8 6M114 142l8 6-8 6M104 140l-8 16" fill="none" stroke="#5fd3ad" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="100" cy="176" r="3" fill="#6b6760" />
    </svg>
  );
}

/** You: a simple person with a coffee, so it's clear which entries are yours. */
export function YouArt({ size = 120, className, title = "You" }: P) {
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} className={className} role="img" aria-label={title}>
      <circle cx="100" cy="104" r="92" fill="var(--you-soft, #f3ebdd)" />
      <circle cx="100" cy="78" r="32" fill="#d9a877" />
      <path d="M68 74c0-22 14-34 32-34s32 12 32 34c-8-10-20-14-32-14s-24 4-32 14z" fill="#2a211a" />
      <circle cx="89" cy="80" r="3.5" fill="#2a211a" />
      <circle cx="111" cy="80" r="3.5" fill="#2a211a" />
      <path d="M90 92c6 4 14 4 20 0" fill="none" stroke="#2a211a" strokeWidth="3" strokeLinecap="round" />
      <path d="M58 196c0-36 18-80 42-80s42 44 42 80z" fill="#8a6a3b" />
      <rect x="120" y="140" width="22" height="26" rx="5" fill="#f6f3ee" />
      <path d="M142 146c8 0 8 14 0 14" fill="none" stroke="#f6f3ee" strokeWidth="4" />
    </svg>
  );
}

/** The official app icon for each service, shown as a small badge. */
export function ServiceBadge({ service, size = 22 }: { service: "chatgpt" | "claude"; size?: number }) {
  const src = service === "chatgpt" ? "/brands/chatgpt.webp" : "/brands/claude.png";
  const alt = service === "chatgpt" ? "ChatGPT" : "Claude";
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="badge" src={src} alt={alt} width={size} height={size} />;
}
