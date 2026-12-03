import type { Metadata, Viewport } from "next";
import { Outfit, Space_Grotesk } from "next/font/google";
import "./globals.css";

const outfit = Outfit({ subsets: ["latin"], weight: ["300", "400", "500", "600", "700"], display: "swap" });
const display = Space_Grotesk({ subsets: ["latin"], weight: ["500", "600", "700"], display: "swap", variable: "--font-display" });

export const metadata: Metadata = {
  title: "Cerebro",
  applicationName: "Cerebro",
  appleWebApp: { capable: true, title: "Cerebro", statusBarStyle: "black-translucent" },
  description: "Cerebro: one shared memory for GPT and Claude.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#080E1D",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${outfit.className} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
