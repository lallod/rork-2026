import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KurdConnect",
  description: "A Kurdish social network MVP for dating, social sharing, and community groups."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

