import WebsiteIcon from "./WebsiteIcon";
import type { PublicWebsiteContent } from "./publicWebsiteContent";
import { websiteItems, websiteText } from "./publicWebsiteContent";

const communityPillars = [
  {
    id: "students",
    icon: "backpack",
    label: "The Heart",
    title: "Students",
    detail:
      "Active, disciplined scholars who arrive eager to question, discover, support one another, and realize their highest potential.",
    value: "Daily Academic Ownership",
  },
  {
    id: "teachers",
    icon: "record_voice_over",
    label: "The Mentors",
    title: "Teachers",
    detail:
      "Dedicated educators providing subject mastery, individualized pedagogical care, and character formation within each instructional session.",
    value: "Subject Matter Mastery",
  },
  {
    id: "parents-guardians",
    icon: "family_restroom",
    label: "The Foundation",
    title: "Parents & Guardians",
    detail:
      "Engaged partners providing moral grounding, home encouragement, and vital collaboration with faculty to sustain scholastic focus.",
    value: "Continuous Home Support",
  },
  {
    id: "bale-robe-community",
    icon: "nature_people",
    label: "The Roots",
    title: "Bale Robe Community",
    detail:
      "A proud regional community offering cultural roots, safe environs, and shared civic hope that sustains school vitality.",
    value: "Civic Strength & Heritage",
  },
];

interface CommunitySectionProps {
  content?: PublicWebsiteContent | null;
}

export default function CommunitySection({ content }: CommunitySectionProps) {
  const community = content?.community;
  const pillars = websiteItems(community?.pillars, communityPillars);

  return (
    <section
      aria-labelledby="biyyaf-community-title"
      className="biyyaf-section biyyaf-section--soft"
      id="community"
    >
      <div className="biyyaf-container">
        <div className="biyyaf-section-intro biyyaf-section-intro--center">
          <span className="biyyaf-kicker">
            {websiteText(community?.kicker, "Our Unified Fabric")}
          </span>
          <h2 className="biyyaf-section-title" id="biyyaf-community-title">
            {websiteText(community?.heading, "Community & Shared Commitment")}
          </h2>
          <p className="biyyaf-lead">
            {websiteText(
              community?.introduction,
              "Academic excellence is never built in isolation. It thrives through the daily harmony and shared investment of four interconnected pillars.",
            )}
          </p>
        </div>
        <div className="biyyaf-community-grid">
          {pillars.map((pillar, index) => {
            const fallback = communityPillars.find((item) => item.id === pillar.id)
              || communityPillars[index]
              || communityPillars[0];
            return (
            <article className="biyyaf-community-card" key={pillar.id || fallback.id}>
              <span
                className={`biyyaf-community-card__icon biyyaf-community-card__icon--${index + 1}`}
              >
                <WebsiteIcon name={fallback.icon} />
              </span>
              <span className="biyyaf-label">
                {websiteText(pillar.label, fallback.label)}
              </span>
              <h3>{websiteText(pillar.title, fallback.title)}</h3>
              <p>{websiteText(pillar.description, fallback.detail)}</p>
              <span className="biyyaf-community-card__value">
                {websiteText(pillar.value, fallback.value)}
              </span>
            </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
