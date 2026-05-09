import { feedPosts, groups, swipeCards } from "./data";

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
            <h3>Groups</h3>
            <p>Build around language, humor, politics, business, and local communities with moderation controls.</p>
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
                    <p>{card.city} · from {card.origin}</p>
                  </div>
                  <div className="pill-row">
                    {card.tags.map((tag) => <span key={tag}>{tag}</span>)}
                  </div>
                </div>
                <p>{card.bio}</p>
                <div className="action-row">
                  <button type="button">Pass</button>
                  <button type="button" className="affirm">Like</button>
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

      <section className="section-grid groups-grid">
        <div>
          <p className="section-label">Groups</p>
          <h2>Private circles and public movements can live side by side.</h2>
          <p className="lede compact">
            The MVP includes creation, listing, and joining flows with clear privacy states and moderation hooks.
          </p>
        </div>
        <div className="group-list">
          {groups.map((group) => (
            <article key={group.name}>
              <strong>{group.name}</strong>
              <span>{group.type}</span>
              <p>{group.detail}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}

