import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site-url";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { AsciiBackToTop } from "@/components/ascii-back-to-top";
import { NeonAuthProvider } from "@/components/neon-auth-provider";
import { RouteTransitionLoader } from "@/components/route-transition-loader";
import "highlight.js/styles/github-dark.css";
import "./globals.css";
import "./home.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const siteUrl = new URL(SITE_URL);

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: {
    default: "Pedro Nunes | Full Stack Developer",
    template: "%s | Pedro Nunes",
  },
  description:
    "Portfólio de Pedro Nunes, desenvolvedor Full Stack com projetos em React, Node.js, Java, PostgreSQL e Redis.",
  keywords: [
    "Pedro Nunes",
    "Full Stack Developer",
    "Java",
    "Spring Boot",
    "React",
    "Next.js",
    "Node.js",
    "PostgreSQL",
  ],
  authors: [{ name: "Pedro Nunes" }],
  creator: "Pedro Nunes",
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: siteUrl,
    title: "Pedro Nunes | Full Stack Developer",
    description: "Projetos, artigos e experimentos de Pedro Nunes, desenvolvedor Full Stack.",
    siteName: "Pedro Nunes",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Pedro Nunes, Full Stack Developer" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Pedro Nunes | Full Stack Developer",
    description: "Projetos, artigos e experimentos de Pedro Nunes, desenvolvedor Full Stack.",
    images: ["/og.png"],
  },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${spaceGrotesk.variable} ${jetBrainsMono.variable}`}>
      <body><NeonAuthProvider><RouteTransitionLoader />{children}<AsciiBackToTop /></NeonAuthProvider></body>
    </html>
  );
}
