import WebsiteIcon from "./WebsiteIcon";
import type { PublicWebsiteContent, PublishedWebsiteImage } from "./publicWebsiteContent";
import {
  websiteImageError,
  websiteImageSource,
  websiteItems,
  websiteText,
} from "./publicWebsiteContent";
import { websiteImages } from "./websiteImages";

const studentLifeFeatures = [
  {
    id: "classroom-laboratory",
    icon: "biotech",
    title: "Classroom & Laboratory Experiences",
    detail:
      "Active learning environments combining guided theoretical instruction with structured laboratory experiments that bridge textbook knowledge and real-world natural phenomena.",
  },
  {
    id: "collaboration-creativity",
    icon: "groups",
    title: "Student Collaboration & Creativity",
    detail:
      "Academic study groups, structured debate tournaments, peer mentoring programs, and creative literary writing clubs that empower students to express viewpoints with confidence.",
  },
  {
    id: "sports-cultural-heritage",
    icon: "sports_soccer",
    title: "Sports, Recreation & Cultural Heritage",
    detail:
      "Highland track and cross-country athletics, inter-house soccer matches, and annual cultural celebrations honoring the rich traditions, folklore, and heritage of Bale and Oromia.",
  },
  {
    id: "ethical-civic-participation",
    icon: "volunteer_activism",
    title: "Ethical & Civic Participation",
    detail:
      "Encouraging moral responsibility, environmental stewardship of the Bale ecosystem, and active community outreach projects that instill lifelong empathy and citizenship.",
  },
];

interface StudentLifeSectionProps {
  content?: PublicWebsiteContent | null;
  images?: PublishedWebsiteImage[];
}

export default function StudentLifeSection({ content, images }: StudentLifeSectionProps) {
  const studentLife = content?.studentLife;
  const feature = studentLife?.feature;
  const featureItems = websiteItems(studentLife?.features, studentLifeFeatures);

  return (
    <section
      aria-labelledby="biyyaf-student-life-title"
      className="biyyaf-section"
      id="student-life"
    >
      <div className="biyyaf-container">
        <div className="biyyaf-section-heading-row">
          <div className="biyyaf-section-intro">
            <span className="biyyaf-kicker">
              {websiteText(studentLife?.kicker, "Life on Campus")}
            </span>
            <h2 className="biyyaf-section-title" id="biyyaf-student-life-title">
              {websiteText(studentLife?.heading, "Student Life & Holistic Development")}
            </h2>
            <p className="biyyaf-lead">
              {websiteText(
                studentLife?.introduction,
                "Beyond lecture halls, high school is a formative proving ground for friendship, character, and discovery in the Bale highlands.",
              )}
            </p>
          </div>
          <div className="biyyaf-student-badge">
            <WebsiteIcon name="diversity_3" />
            {websiteText(studentLife?.badge, "Thriving Student Body")}
          </div>
        </div>

        <div className="biyyaf-student-life-grid">
          <figure className="biyyaf-lab-feature">
            <img
              alt={websiteText(
                feature?.image?.altText,
                "Illustrative laboratory placeholder photo, not a photograph of Biyyaf Secondary School",
              )}
              className="biyyaf-lab-feature__image"
              loading="lazy"
              onError={(event) => websiteImageError(event, websiteImages.laboratory)}
              src={websiteImageSource(feature?.image, images, websiteImages.laboratory)}
            />
            <figcaption className="biyyaf-lab-feature__caption">
              <span className="biyyaf-kicker">
                {websiteText(feature?.kicker, "Empirical Rigor")}
              </span>
              <span className="biyyaf-image-note">
                {websiteText(
                  feature?.imageCaption,
                  "Illustrative placeholder; not photographed at Biyyaf School.",
                )}
              </span>
              <h3>{websiteText(feature?.title, "Science in Action")}</h3>
              <p>
                {websiteText(
                  feature?.description,
                  "Hands-on practical experiments foster scientific inquiry, precision, and collaborative problem-solving across biology, chemistry, and physics modules.",
                )}
              </p>
            </figcaption>
          </figure>

          <div className="biyyaf-feature-list">
            {featureItems.map((item, index) => {
              const fallback = studentLifeFeatures.find((entry) => entry.id === item.id)
                || studentLifeFeatures[index]
                || studentLifeFeatures[0];
              return (
              <article className="biyyaf-feature-card" key={item.id || fallback.id}>
                <span
                  className={`biyyaf-feature-card__icon biyyaf-feature-card__icon--${index + 1}`}
                >
                  <WebsiteIcon name={fallback.icon} />
                </span>
                <span>
                  <h3>{websiteText(item.title, fallback.title)}</h3>
                  <p>{websiteText(item.description, fallback.detail)}</p>
                </span>
              </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
