import type { Metadata } from "next";
import "./styles.css";

export const metadata: Metadata = {
  title: "KurdLove Synthetic Photo Pool",
  description: "Static host for KurdLove synthetic/internal profile-photo pool.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
