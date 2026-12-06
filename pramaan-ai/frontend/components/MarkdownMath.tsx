"use client";

import Markdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";

const REMARK_PLUGINS = [remarkMath];
const REHYPE_PLUGINS = [rehypeKatex];

/**
 * Local models sometimes emit LaTeX with \(...\) or \[...\] delimiters,
 * double-escaped delimiters, or bare environments. remark-math understands
 * `$...$` and `$$...$$`, so normalise the common variants before parsing.
 */
export function normalizeMath(input: string): string {
  if (!input) return "";

  let text = input;
  // Double-escaped delimiters occasionally survive JSON decoding as `\\(`.
  text = text.replace(/\\\\\(/g, "\\(").replace(/\\\\\[/g, "\\[");
  // Block math: \[ ... \] -> $$ ... $$
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_, body: string) => `\n\n$$\n${body.trim()}\n$$\n\n`);
  // Inline math: \( ... \) -> $ ... $
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_, body: string) => `$${body.trim()}$`);
  // Bare LaTeX environments -> display math.
  text = text.replace(
    /\\begin\{(equation|align|aligned|gather|multline|split|cases)\*?\}[\s\S]*?\\end\{\1\*?\}/g,
    (match) => `\n\n$$\n${match}\n$$\n\n`,
  );

  return text;
}

export function MarkdownMath({
  text,
  tone = "light",
  className = "",
}: {
  text: string;
  tone?: "light" | "dark";
  className?: string;
}) {
  if (!text) return null;

  return (
    <div className={`md-body ${tone === "dark" ? "md-dark" : "md-light"} ${className}`}>
      <Markdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS}>
        {normalizeMath(text)}
      </Markdown>
    </div>
  );
}
