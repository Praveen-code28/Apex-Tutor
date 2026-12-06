export function Seal({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="seal-stroke" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f7c06a" />
          <stop offset="55%" stopColor="#f2a33c" />
          <stop offset="100%" stopColor="#4fd1b8" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="21" fill="#0e1524" stroke="#223049" strokeWidth="1" />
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
      <circle cx="24" cy="24" r="1.4" fill="#4fd1b8" />
    </svg>
  );
}
