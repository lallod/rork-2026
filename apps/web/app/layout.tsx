import type { Metadata } from "next";
import "./globals.css";
import "./admin-redesign.css";
import "./admin-module-theme.css";
import "./sorani-font.css";
import { publicSiteConfig } from "../lib/public-site";

export const metadata: Metadata = {
  title: "KurdLove",
  description: "A Kurdish social network for dating, social sharing, services, events, and community discovery.",
  metadataBase: publicSiteConfig.publicOrigin ? new URL(publicSiteConfig.publicOrigin) : undefined,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

