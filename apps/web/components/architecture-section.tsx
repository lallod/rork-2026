import { endpointSections } from "./data";

export function ArchitectureSection() {
  return (
    <section className="section-grid" id="stack">
      <div>
        <p className="section-label">Architecture</p>
        <h2>MVP stack designed for web and mobile from day one.</h2>
        <p className="lede compact">
          Next.js powers the web experience, Expo powers mobile, and Express with PostgreSQL and Redis gives us a fast MVP backend.
        </p>
      </div>
      <div className="endpoint-grid">
        {endpointSections.map((section) => (
          <article key={section.title}>
            <h3>{section.title}</h3>
            <ul>
              {section.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

