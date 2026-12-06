import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function Icon({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function ArrowRight(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 12h15" />
      <path d="m13 6 6 6-6 6" />
    </Icon>
  );
}

export function ArrowLeft(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M20 12H5" />
      <path d="m11 18-6-6 6-6" />
    </Icon>
  );
}

export function AudioLines(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 10v4" />
      <path d="M8 7v10" />
      <path d="M12 4v16" />
      <path d="M16 7v10" />
      <path d="M20 10v4" />
    </Icon>
  );
}

export function BookOpen(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 6.5C10.5 5.3 8.5 4.8 6 5c-.9.1-1.5.8-1.5 1.7v10.6c0 1 .8 1.7 1.8 1.6 2.3-.2 4.1.2 5.7 1.3 1.6-1.1 3.4-1.5 5.7-1.3 1 .1 1.8-.6 1.8-1.6V6.7c0-.9-.6-1.6-1.5-1.7-2.5-.2-4.5.3-6 1.5Z" />
      <path d="M12 6.5v13.7" />
    </Icon>
  );
}

export function Fingerprint(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 11a1 1 0 0 0-1 1v3a1 1 0 0 1-2 0v-3a3 3 0 0 1 6 0v4" />
      <path d="M8 8.5a5.5 5.5 0 0 1 9 4.2V17" />
      <path d="M5.5 11a7 7 0 0 1 13-3.7" />
      <path d="M5 15v2" />
      <path d="M18.5 14.5V18" />
    </Icon>
  );
}

export function ShieldCheck(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3.2 5 6v5.4c0 4.3 2.8 7.5 7 9.4 4.2-1.9 7-5.1 7-9.4V6l-7-2.8Z" />
      <path d="m9 12 2 2 4-4" />
    </Icon>
  );
}

export function Sparkles(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 4.5 13.4 9l4.6 1.4-4.6 1.4L12 16.5l-1.4-4.7L6 10.4 10.6 9 12 4.5Z" />
      <path d="M18.5 15.5 19.2 18l2.3.8-2.3.7-.7 2.5-.8-2.5-2.2-.7 2.2-.8.8-2.5Z" />
    </Icon>
  );
}

export function Send(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m4.5 11.5 15-7-5.6 15.2-2.6-6.2-6.8-2Z" />
      <path d="m11.3 13.5 4.2-4.2" />
    </Icon>
  );
}

export function Mic(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
      <path d="M12 18v3" />
      <path d="M9 21h6" />
    </Icon>
  );
}

export function Square(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function Volume2(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 9.5h3l4-3.5v12l-4-3.5H4v-5Z" />
      <path d="M15 9a4.5 4.5 0 0 1 0 6" />
      <path d="M17.5 6.5a8 8 0 0 1 0 11" />
    </Icon>
  );
}

export function Copy(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
    </Icon>
  );
}

export function Check(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m5 12.5 4.5 4.5L19 6.5" />
    </Icon>
  );
}

export function X(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m6 6 12 12" />
      <path d="M18 6 6 18" />
    </Icon>
  );
}

export function Loader(props: IconProps) {
  return (
    <Icon {...props} className={`animate-spin ${props.className ?? ""}`}>
      <path d="M12 3a9 9 0 1 0 9 9" />
    </Icon>
  );
}

export function Play(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 5.5v13l11-6.5-11-6.5Z" />
    </Icon>
  );
}

export function RotateCcw(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 10a8 8 0 1 1 2.3 6" />
      <path d="M4 5v5h5" />
    </Icon>
  );
}

export function ChevronDown(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m6 9 6 6 6-6" />
    </Icon>
  );
}

export function Lock(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="5" y="10" width="14" height="10" rx="2" />
      <path d="M8 10V7.5a4 4 0 0 1 8 0V10" />
    </Icon>
  );
}

export function Brain(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.5 4.5A2.8 2.8 0 0 0 7 7.3 3 3 0 0 0 5 10a3 3 0 0 0 1 2.2A3 3 0 0 0 7 17a2.8 2.8 0 0 0 2.5 2.5V4.5Z" />
      <path d="M14.5 4.5A2.8 2.8 0 0 1 17 7.3a3 3 0 0 1 2 2.7 3 3 0 0 1-1 2.2A3 3 0 0 1 17 17a2.8 2.8 0 0 1-2.5 2.5V4.5Z" />
    </Icon>
  );
}

export function Target(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function CalendarClock(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M20 11.5V6a1.5 1.5 0 0 0-1.5-1.5h-13A1.5 1.5 0 0 0 4 6v12a1.5 1.5 0 0 0 1.5 1.5H11" />
      <path d="M8 3v3" />
      <path d="M16 3v3" />
      <path d="M4 8h16" />
      <circle cx="17.5" cy="17.5" r="4" />
      <path d="M17.5 15.8v1.9l1.3.8" />
    </Icon>
  );
}

export function ExternalLink(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M14 4h6v6" />
      <path d="m20 4-8.5 8.5" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </Icon>
  );
}

export function AlertTriangle(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 4 2.8 19.5h18.4L12 4Z" />
      <path d="M12 9.5v4.5" />
      <circle cx="12" cy="17" r="0.8" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function Info(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <circle cx="12" cy="8" r="0.9" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function Trophy(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" />
      <path d="M8 5.5H5.5V8a3 3 0 0 0 3 3" />
      <path d="M16 5.5h2.5V8a3 3 0 0 1-3 3" />
      <path d="M12 13v4" />
      <path d="M8.5 20h7" />
    </Icon>
  );
}

export function Gauge(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 15a8 8 0 1 1 16 0" />
      <path d="m12 13 4-3.5" />
      <path d="M4 18.5h16" />
    </Icon>
  );
}

export function Hash(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 4 7 20" />
      <path d="M17 4l-2 16" />
      <path d="M5 9h15" />
      <path d="M4 15h15" />
    </Icon>
  );
}

export function Link2(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.5 14.5 14.5 9.5" />
      <path d="M7.5 16.5 6 18a3.5 3.5 0 0 1-5-5l2-2" />
      <path d="M16.5 7.5 18 6a3.5 3.5 0 0 1 5 5l-2 2" />
    </Icon>
  );
}

export function CopyCheck(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.5 12.5 6.5 15.5 12 9.5" />
      <path d="M11 19.5h9" />
      <path d="M11 15.5h6" />
    </Icon>
  );
}

export function Expand(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 4H4v5" />
      <path d="M15 4h5v5" />
      <path d="M20 15v5h-5" />
      <path d="M4 15v5h5" />
    </Icon>
  );
}

export function Shrink(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 9h5V4" />
      <path d="M20 9h-5V4" />
      <path d="M15 20v-5h5" />
      <path d="M9 20v-5H4" />
    </Icon>
  );
}

export function Compass(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
    </Icon>
  );
}

export function ArrowUp(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </Icon>
  );
}

export function User(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M19 21a7 7 0 0 0-14 0" />
      <circle cx="12" cy="8" r="4" />
    </Icon>
  );
}

export function ListTree(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 6h11" />
      <path d="M12 12h8" />
      <path d="M15 18h5" />
      <path d="M4 6v12" />
      <path d="M4 12h5" />
      <path d="m6 4-2 2 2 2" />
    </Icon>
  );
}

export function Award(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="8.5" r="5" />
      <path d="m8.7 12.8-1.7 8 5-3 5 3-1.7-8" />
      <path d="m10.2 8.6 1.2 1.2 2.4-2.5" />
    </Icon>
  );
}

export function Flame(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5Z" />
    </Icon>
  );
}

export function GitBranch(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 3v12" />
      <circle cx="18" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M18 9a9 9 0 0 1-9 9" />
    </Icon>
  );
}

export function Zap(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z" />
    </Icon>
  );
}

export function GraduationCap(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M22 10 12 5 2 10l10 5 10-5Z" />
      <path d="M6 12v5c3 2 9 2 12 0v-5" />
      <path d="M22 10v6" />
    </Icon>
  );
}

export function Bot(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="5" y="7" width="14" height="12" rx="3" />
      <path d="M12 3v4" />
      <circle cx="9" cy="13" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="13" r="1" fill="currentColor" stroke="none" />
      <path d="M9.5 17h5" />
    </Icon>
  );
}

export function Smile(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 14s1.5 2 4 2 4-2 4-2" />
      <circle cx="9" cy="9.5" r="0.7" fill="currentColor" stroke="none" />
      <circle cx="15" cy="9.5" r="0.7" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function HelpCircle(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9a2.5 2.5 0 1 1 4 2c-.9.7-1.5 1.2-1.5 2.5" />
      <circle cx="12" cy="17" r="0.8" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function Minus(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12h14" />
    </Icon>
  );
}

export function Plus(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </Icon>
  );
}

export function Share2(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 10.5 6.8-4" />
      <path d="m8.6 13.5 6.8 4" />
    </Icon>
  );
}

export function Feather(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M20.2 3.8a4.5 4.5 0 0 0-6.4 0L4 13.6V20h6.4l9.8-9.8a4.5 4.5 0 0 0 0-6.4Z" />
      <path d="M16 8 2 22" />
      <path d="M17.5 15H9" />
    </Icon>
  );
}

export function CheckCircle2(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </Icon>
  );
}
