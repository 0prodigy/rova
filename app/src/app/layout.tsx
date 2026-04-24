import type { Metadata } from "next";
import { Fraunces, DM_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-display", display: "swap" });
const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Rova — Your Autonomous Growth Agent",
  description:
    "Rova is an agent-first social media growth platform. Set a goal, connect your accounts, and let Rova's AI agent handle outreach, content, and engagement — autonomously.",
  keywords: [
    "AI social media agent",
    "autonomous growth agent",
    "LinkedIn outreach automation",
    "Instagram collab agent",
    "social media AI",
  ],
  openGraph: {
    title: "Rova — Your Autonomous Growth Agent",
    description: "Set a goal. Rova's agent does the rest.",
    siteName: "Rova",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Rova — Your Autonomous Growth Agent",
    description: "Set a goal. Rova's agent does the rest.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`h-full ${fraunces.variable} ${dmSans.variable} ${mono.variable}`}>
      <body className="min-h-full flex flex-col antialiased">{children}</body>
    </html>
  );
}
