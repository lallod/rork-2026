import { metrics, swipeCards } from "./data";

export function HeroSection() {
  return (
    <section className="hero">
      <div className="hero-copy">
        <p className="eyebrow">KurdConnect</p>
        <h1>One place for Kurdish dating, culture, and community.</h1>
        <p className="lede">
          An MVP that blends swipe discovery, a visual social feed, services, events, and hashtag/location search for people across Kurdistan and the diaspora.
        </p>
        <div className="cta-row">
          <a href="#product" className="primary-link">Explore MVP</a>
          <a href="#stack" className="secondary-link">View architecture</a>
        </div>
        <div className="metric-row">
          {metrics.map((metric) => (
            <div key={metric.label}>
              <strong>{metric.value}</strong>
              <span>{metric.label}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="hero-panel">
        <div className="floating-note note-top">Dark + light mode ready</div>
        <div className="phone-frame">
          <div className="screen-gradient" />
          <div className="screen-content">
            <span className="badge">Dating</span>
            <h2>Swipe with cultural context.</h2>
            <p>Profiles foreground language, origin, and intentions before chat unlocks.</p>
            <div className="mini-card-stack">
              {swipeCards.map((card) => (
                <article className="mini-card" key={card.name}>
                  <div>
                    <h3>{card.name}, {card.age}</h3>
                    <p>{card.city} - {card.origin}</p>
                  </div>
                  <p>{card.bio}</p>
                  <ul>
                    {card.tags.map((tag) => <li key={tag}>{tag}</li>)}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </div>
        <div className="floating-note note-bottom">Kurmanji - Sorani - English - Norwegian</div>
      </div>
    </section>
  );
}

