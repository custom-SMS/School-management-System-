import WebsiteIcon from "./WebsiteIcon";

const communityPillars = [
  {
    icon: "backpack",
    label: "The Heart",
    title: "Students",
    detail:
      "Active, disciplined scholars who arrive eager to question, discover, support one another, and realize their highest potential.",
    value: "Daily Academic Ownership",
  },
  {
    icon: "record_voice_over",
    label: "The Mentors",
    title: "Teachers",
    detail:
      "Dedicated educators providing subject mastery, individualized pedagogical care, and character formation within each instructional session.",
    value: "Subject Matter Mastery",
  },
  {
    icon: "family_restroom",
    label: "The Foundation",
    title: "Parents & Guardians",
    detail:
      "Engaged partners providing moral grounding, home encouragement, and vital collaboration with faculty to sustain scholastic focus.",
    value: "Continuous Home Support",
  },
  {
    icon: "nature_people",
    label: "The Roots",
    title: "Bale Robe Community",
    detail:
      "A proud regional community offering cultural roots, safe environs, and shared civic hope that sustains school vitality.",
    value: "Civic Strength & Heritage",
  },
];

export default function CommunitySection() {
  return (
    <section
      aria-labelledby="biyyaf-community-title"
      className="biyyaf-section biyyaf-section--soft"
      id="community"
    >
      <div className="biyyaf-container">
        <div className="biyyaf-section-intro biyyaf-section-intro--center">
          <span className="biyyaf-kicker">Our Unified Fabric</span>
          <h2 className="biyyaf-section-title" id="biyyaf-community-title">
            Community &amp; Shared Commitment
          </h2>
          <p className="biyyaf-lead">
            Academic excellence is never built in isolation. It thrives through
            the daily harmony and shared investment of four interconnected
            pillars.
          </p>
        </div>
        <div className="biyyaf-community-grid">
          {communityPillars.map((pillar, index) => (
            <article className="biyyaf-community-card" key={pillar.title}>
              <span
                className={`biyyaf-community-card__icon biyyaf-community-card__icon--${index + 1}`}
              >
                <WebsiteIcon name={pillar.icon} />
              </span>
              <span className="biyyaf-label">{pillar.label}</span>
              <h3>{pillar.title}</h3>
              <p>{pillar.detail}</p>
              <span className="biyyaf-community-card__value">{pillar.value}</span>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
