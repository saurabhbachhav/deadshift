import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Rajdhani, Share_Tech_Mono } from "next/font/google";
import "./globals.css";

const rajdhani = Rajdhani({
  weight: ["400", "500", "600", "700"],
  subsets: ["latin", "devanagari"],
  variable: "--font-rajdhani",
  display: "swap",
});

const shareTechMono = Share_Tech_Mono({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-cctv",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Game Store", template: "%s · Game Store" },
  description: "Pick a game: Deadshift, the co-op office zombie FPS, or Ghat Express, a Himalayan bus free-drive.",
  icons: {
    icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='%23100c0b'/><path d='M6 22 L13 11 L17 17 L20 13 L26 22 Z' fill='%23f5a623'/></svg>",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${rajdhani.variable} ${shareTechMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}