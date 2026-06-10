import { ArchitectureSection } from "../components/architecture-section";
import { HeroSection } from "../components/hero-section";
import { ProductShowcase } from "../components/product-showcase";

export default function HomePage() {
  return (
    <main className="page-shell">
      <HeroSection />
      <ProductShowcase />
      <ArchitectureSection />
    </main>
  );
}
