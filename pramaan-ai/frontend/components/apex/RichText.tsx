import { MarkdownMath } from "@/components/MarkdownMath";

export function RichText({ text, className = "" }: { text: string; className?: string }) {
  if (!text) return null;
  return (
    <MarkdownMath
      text={text}
      tone="light"
      className={`font-apex-body text-apex-body-lg text-apex-on-surface ${className}`}
    />
  );
}
