// Marketing layout — wraps NavBar + Footer around all (marketing) routes.
// Sets overriding metadata for marketing pages (post-pivot copy).
import type { Metadata } from "next";
import { NavBar } from "@/components/marketing/NavBar";
import { Footer } from "@/components/marketing/Footer";

export const metadata: Metadata = {
  title: "Rova — Your Personal Autonomous Product Factory",
  description:
    "Rova ships AI products in domains where domain expertise is the moat — SEO audits, career ops, and more. One key. One stack. Days to ship a new product, not months.",
  openGraph: {
    title: "Rova — Your Personal Autonomous Product Factory",
    description: "Set a goal. Rova ships the product.",
    siteName: "Rova",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Rova — Your Personal Autonomous Product Factory",
    description: "Set a goal. Rova ships the product.",
  },
};

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div
      className="flex min-h-screen flex-col"
      style={{ background: "var(--bg-0)" }}
    >
      <NavBar />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
}
