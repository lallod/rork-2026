import type { ReactNode } from "react";
import { PublicSiteChrome } from "../../components/public/PublicSiteChrome";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return <PublicSiteChrome>{children}</PublicSiteChrome>;
}
