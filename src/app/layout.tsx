import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { themeScript } from "@/components/theme";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Archly: the AI app architect", template: "%s · Archly" },
  description:
    "Archly turns an app idea into a full blueprint: requirements, database, backend, frontend and design, with every AI change reviewed before it lands.",
  applicationName: "Archly",
  openGraph: {
    title: "Archly: the AI app architect",
    description:
      "Turn an app idea into a full blueprint: requirements, database, backend, frontend and design. Every AI change is reviewed before it lands.",
    siteName: "Archly",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Archly: the AI app architect",
    description: "Turn an app idea into a full blueprint, with every AI change reviewed before it lands.",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0d12" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${mono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans" suppressHydrationWarning>
        {/* First stop for keyboard users: jumps past the header to the page's main region. */}
        <a
          href="#main"
          className="sr-only rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100]"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
