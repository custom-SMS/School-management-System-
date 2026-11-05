import WebsiteIcon from "./WebsiteIcon";
import { websiteImages } from "./websiteImages";

const studentLifeFeatures = [
  {
    icon: "biotech",
    title: "Classroom & Laboratory Experiences",
    detail:
      "Active learning environments combining guided theoretical instruction with structured laboratory experiments that bridge textbook knowledge and real-world natural phenomena.",
  },
  {
    icon: "groups",
    title: "Student Collaboration & Creativity",
    detail:
      "Academic study groups, structured debate tournaments, peer mentoring programs, and creative literary writing clubs that empower students to express viewpoints with confidence.",
  },
  {
    icon: "sports_soccer",
    title: "Sports, Recreation & Cultural Heritage",
    detail:
      "Highland track and cross-country athletics, inter-house soccer matches, and annual cultural celebrations honoring the rich traditions, folklore, and heritage of Bale and Oromia.",
  },
  {
    icon: "volunteer_activism",
    title: "Ethical & Civic Participation",
    detail:
      "Encouraging moral responsibility, environmental stewardship of the Bale ecosystem, and active community outreach projects that instill lifelong empathy and citizenship.",
  },
];

export default function StudentLifeSection() {
  return (
    <section
      aria-labelledby="biyyaf-student-life-title"
      className="biyyaf-section"
      id="student-life"
    >
      <div className="biyyaf-container">
        <div className="biyyaf-section-heading-row">
          <div className="biyyaf-section-intro">
            <span className="biyyaf-kicker">Life on Campus</span>
            <h2 className="biyyaf-section-title" id="biyyaf-student-life-title">
              Student Life &amp; Holistic Development
            </h2>
            <p className="biyyaf-lead">
              Beyond lecture halls, high school is a formative proving ground
              for friendship, character, and discovery in the Bale highlands.
            </p>
          </div>
          <div className="biyyaf-student-badge">
            <WebsiteIcon name="diversity_3" />
            Thriving Student Body
          </div>
        </div>

        <div className="biyyaf-student-life-grid">
          <figure className="biyyaf-lab-feature">
            <img
              alt="Illustrative laboratory placeholder photo, not a photograph of Biyyaf Secondary School"
              className="biyyaf-lab-feature__image"
              loading="lazy"
              src={websiteImages.laboratory}
            />
            <figcaption className="biyyaf-lab-feature__caption">
              <span className="biyyaf-kicker">Empirical Rigor</span>
              <span className="biyyaf-image-note">
                Illustrative placeholder; not photographed at Biyyaf School.
              </span>
              <h3>Science in Action</h3>
              <p>
                Hands-on practical experiments foster scientific inquiry,
                precision, and collaborative problem-solving across biology,
                chemistry, and physics modules.
              </p>
            </figcaption>
          </figure>

          <div className="biyyaf-feature-list">
            {studentLifeFeatures.map((feature, index) => (
              <article className="biyyaf-feature-card" key={feature.title}>
                <span
                  className={`biyyaf-feature-card__icon biyyaf-feature-card__icon--${index + 1}`}
                >
                  <WebsiteIcon name={feature.icon} />
                </span>
                <span>
                  <h3>{feature.title}</h3>
                  <p>{feature.detail}</p>
                </span>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
