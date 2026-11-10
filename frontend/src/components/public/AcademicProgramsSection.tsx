import WebsiteIcon from "./WebsiteIcon";
import type { PublicWebsiteContent } from "./publicWebsiteContent";
import { websiteItems, websiteText } from "./publicWebsiteContent";

const lowerSecondaryPillars = [
  {
    id: "core-sciences",
    title: "Core Sciences:",
    detail:
      "General Biology, Chemistry fundamentals, and introductory Physics with basic laboratory protocols.",
  },
  {
    id: "mathematics",
    title: "Mathematics:",
    detail: "Algebraic expressions, geometry proofs, coordinate analysis, and statistics.",
  },
  {
    id: "social-studies",
    title: "Social Studies:",
    detail:
      "Ethiopian and World History, Regional Geography, and Environmental Awareness.",
  },
  {
    id: "languages-civic-ethics",
    title: "Languages & Civic Ethics:",
    detail:
      "English Language Proficiency, Afaan Oromoo literature, and Democratic Citizenry.",
  },
];

const upperSecondaryStreams = [
  {
    id: "natural-sciences",
    icon: "biotech",
    title: "Stream A: Natural Sciences",
    description:
      "Physics, Organic & Inorganic Chemistry, Advanced Biology, Technical Mathematics, and hands-on laboratory experimentation geared for Medicine, Engineering, and Tech careers.",
  },
  {
    id: "social-sciences",
    icon: "account_balance",
    title: "Stream B: Social Sciences",
    description:
      "Economics, Socio-Economic Geography, Ethiopian History, Business Fundamentals, and Analytical Humanities structured for Law, Public Policy, Social Administration, and Commerce.",
  },
];

function ProgramCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <article className={`biyyaf-program-card ${className}`}>{children}</article>;
}

interface AcademicProgramsSectionProps {
  content?: PublicWebsiteContent | null;
}

export default function AcademicProgramsSection({ content }: AcademicProgramsSectionProps) {
  const academics = content?.academics;
  const lower = academics?.lowerSecondary;
  const upper = academics?.upperSecondary;
  const pillars = websiteItems(lower?.pillars, lowerSecondaryPillars);
  const streams = websiteItems(upper?.streams, upperSecondaryStreams);

  return (
    <section
      aria-labelledby="biyyaf-academics-title"
      className="biyyaf-section biyyaf-section--soft"
      id="academic-programs"
    >
      <div className="biyyaf-container">
        <div className="biyyaf-section-intro">
          <span className="biyyaf-kicker">
            {websiteText(academics?.kicker, "Standard-Aligned Curriculum")}
          </span>
          <h2 className="biyyaf-section-title" id="biyyaf-academics-title">
            {websiteText(academics?.heading, "Our Academic Programs")}
          </h2>
          <p className="biyyaf-lead">
            {websiteText(
              academics?.introduction,
              "We support students through the important stages of secondary education, helping them develop knowledge, confidence, and the skills needed for the future.",
            )}
          </p>
        </div>

        <div className="biyyaf-programs">
          <ProgramCard className="biyyaf-program-card--lower">
            <div>
              <div className="biyyaf-program-card__labels">
                <span className="biyyaf-grade-label">
                  {websiteText(lower?.gradeLabel, "Grades 9 – 10")}
                </span>
                <span className="biyyaf-label">
                  {websiteText(lower?.tierLabel, "Foundation Tier")}
                </span>
              </div>
              <h3>{websiteText(lower?.title, "Lower Secondary Education")}</h3>
              <p>
                {websiteText(
                  lower?.description,
                  "During Grades 9 and 10, learners consolidate core academic principles across analytical disciplines, solidifying critical reading, mathematical literacy, and empirical laboratory methods necessary for senior specialization.",
                )}
              </p>
              <h4 className="biyyaf-program-card__subhead">
                <WebsiteIcon name="schema" />
                {websiteText(lower?.pillarsHeading, "Curricular Core Pillars:")}
              </h4>
              <ul className="biyyaf-check-list">
                {pillars.map((pillar, index) => {
                  const fallback = lowerSecondaryPillars.find((item) => item.id === pillar.id)
                    || lowerSecondaryPillars[index]
                    || lowerSecondaryPillars[0];
                  return (
                  <li key={pillar.id || fallback.id}>
                    <WebsiteIcon name="check_circle" />
                    <span>
                      <strong>{websiteText(pillar.title, fallback.title)}</strong>{" "}
                      {websiteText(pillar.detail, fallback.detail)}
                    </span>
                  </li>
                  );
                })}
              </ul>
            </div>
            <div className="biyyaf-program-card__footer">
              <WebsiteIcon name="menu_book" />
              <span>
                <strong>{websiteText(lower?.footerTitle, "Standard Textbooks")}</strong>
                <small>
                  {websiteText(lower?.footerDescription, "Aligned with National Curriculum")}
                </small>
              </span>
              <span className="biyyaf-label">
                {websiteText(lower?.footerLabel, "Comprehensive")}
              </span>
            </div>
          </ProgramCard>

          <ProgramCard className="biyyaf-program-card--upper">
            <div>
              <div className="biyyaf-program-card__labels">
                <span className="biyyaf-grade-label biyyaf-grade-label--gold">
                  {websiteText(upper?.gradeLabel, "Grades 11 – 12")}
                </span>
                <span className="biyyaf-label">
                  {websiteText(upper?.tierLabel, "Specialized Streams")}
                </span>
              </div>
              <h3>{websiteText(upper?.title, "Upper Secondary Education")}</h3>
              <p>
                {websiteText(
                  upper?.description,
                  "Upper secondary prepares scholars for the Ethiopian Secondary School Leaving Certificate Examination (ESSLCE) and university entrance. Students commit to one of two dedicated academic pathways.",
                )}
              </p>
              {streams.map((stream, index) => {
                const fallback = upperSecondaryStreams.find((item) => item.id === stream.id)
                  || upperSecondaryStreams[index]
                  || upperSecondaryStreams[0];
                return (
              <div className="biyyaf-stream" key={stream.id || fallback.id}>
                <h4>
                  <WebsiteIcon name={fallback.icon} />
                  {websiteText(stream.title, fallback.title)}
                </h4>
                <p>
                  {websiteText(stream.description, fallback.description)}
                </p>
              </div>
                );
              })}
            </div>
            <div className="biyyaf-program-card__footer">
              <WebsiteIcon name="workspace_premium" />
              <span>
                <strong>{websiteText(upper?.footerTitle, "ESSLCE Preparation")}</strong>
                <small>{websiteText(upper?.footerDescription, "University Entrance Focus")}</small>
              </span>
              <span className="biyyaf-label">
                {websiteText(upper?.footerLabel, "Senior Division")}
              </span>
            </div>
          </ProgramCard>
        </div>
      </div>
    </section>
  );
}
