import { feedPosts, serviceHighlights, swipeCards } from "./data";

export function ProductShowcase() {
  return (
    <>
      <section className="section-grid" id="product">
        <div>
          <p className="section-label">Product surfaces</p>
          <h2>Three experiences, one identity graph.</h2>
        </div>
        <div className="surface-list">
          <article>
            <span>01</span>
            <h3>Dating</h3>
            <p>Swipe by age, language, city, and origin. Mutual likes unlock private chat.</p>
          </article>
          <article>
            <span>02</span>
            <h3>Social feed</h3>
            <p>Share images, video, or status updates. Verified organizations can publish events and offers.</p>
          </article>
          <article>
            <span>03</span>
            <h3>Services</h3>
            <p>Find providers by category, subcategory, location, and hashtag, then contact them in chat.</p>
          </article>
        </div>
      </section>

      <section className="section-grid showcase">
        <div className="showcase-panel warm">
          <p className="section-label">Swipe deck</p>
          <h2>Intentional discovery, not anonymous browsing.</h2>
          <div className="stacked-cards">
            {swipeCards.map((card) => (
              <article className="profile-card" key={card.name}>
                <div className="profile-card-header">
                  <div>
                    <h3>{card.name}, {card.age}</h3>
                    <p>{card.city} - from {card.origin}</p>
                  </div>
                  <div className="pill-row">
                    {card.tags.map((tag) => <span key={tag}>{tag}</span>)}
                  </div>
                </div>
                <p>{card.bio}</p>
                <div className="action-row">
                  <span className="mock-action">Pass</span>
                  <span className="mock-action affirm">Like</span>
                </div>
              </article>
            ))}
          </div>
        </div>
        <div className="showcase-panel cool">
          <p className="section-label">Social feed</p>
          <h2>A calm, image-led feed for community stories.</h2>
          <div className="feed-list">
            {feedPosts.map((post) => (
              <article className="feed-item" key={post.caption}>
                <div>
                  <strong>{post.author}</strong>
                  <span>{post.role}</span>
                </div>
                <p>{post.caption}</p>
                <small>{post.meta}</small>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section-grid services-grid">
        <div>
          <p className="section-label">Services</p>
          <h2>Service profiles for trusted local providers.</h2>
          <p className="lede compact">
            Providers can show portfolios, services offered, price indication, reviews, and a message-first contact flow.
          </p>
        </div>
        <div className="service-list">
          {serviceHighlights.map((item) => (
            <article key={item.name}>
              <strong>{item.name}</strong>
              <span>{item.type}</span>
              <p>{item.detail}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
