import type { Metadata, Viewport } from "next";
import { Public_Sans } from "next/font/google";
import localFont from "next/font/local";

import "./globals.css";

// Newsreader is vendored: Google's CSS response for it currently omits the file
// extension, which makes next/font/google fall back silently. Local files keep
// the serif stable offline, where a demo laptop often is.
const newsreader = localFont({
  variable: "--font-newsreader",
  display: "swap",
  src: [
    { path: "./fonts/newsreader-latin.woff2", weight: "400 500", style: "normal" },
    { path: "./fonts/newsreader-latin-italic.woff2", weight: "400 500", style: "italic" },
  ],
});

const publicSans = Public_Sans({
  variable: "--font-public-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "AegisPass: Agent Passport and treasury",
  description:
    "Passkey sign-in, Ed25519 Agent Passports, and a treasury that records the debit before sandbox code runs.",
};

export const viewport: Viewport = {
  themeColor: "#F2F2ED",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${newsreader.variable} ${publicSans.variable}`}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:border focus:border-ink focus:bg-chalk focus:px-3 focus:py-2 focus:type-small focus:text-ink"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
