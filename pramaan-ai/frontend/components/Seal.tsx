export function Seal({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="seal-stroke" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ea580c" />
          <stop offset="55%" stopColor="#c2410c" />
          <stop offset="100%" stopColor="#0f766e" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="21" fill="#f5f5f4" stroke="#e7e5e4" strokeWidth="1" />
      <circle
        cx="24"
        cy="24"
        r="17.5"
        fill="none"
        stroke="url(#seal-stroke)"
        strokeWidth="1.6"
        strokeDasharray="3 4"
        opacity="0.9"
      />
      <path
        d="M16 25.5 21.5 31 32.5 17.5"
        fill="none"
        stroke="url(#seal-stroke)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="24" cy="24" r="1.4" fill="#0f766e" />
    </svg>
  );
}
