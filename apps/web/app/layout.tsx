import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KurdConnect",
  description: "A Kurdish social network MVP for dating, social sharing, services, events, and community discovery."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

