import WebsiteIcon from "./WebsiteIcon";

const lowerSecondaryPillars = [
  {
    title: "Core Sciences:",
    detail:
      "General Biology, Chemistry fundamentals, and introductory Physics with basic laboratory protocols.",
  },
  {
    title: "Mathematics:",
    detail: "Algebraic expressions, geometry proofs, coordinate analysis, and statistics.",
  },
  {
    title: "Social Studies:",
    detail:
      "Ethiopian and World History, Regional Geography, and Environmental Awareness.",
  },
  {
    title: "Languages & Civic Ethics:",
    detail:
      "English Language Proficiency, Afaan Oromoo literature, and Democratic Citizenry.",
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

export default function AcademicProgramsSection() {
  return (
    <section
      aria-labelledby="biyyaf-academics-title"
      className="biyyaf-section biyyaf-section--soft"
      id="academic-programs"
    >
      <div className="biyyaf-container">
        <div className="biyyaf-section-intro">
          <span className="biyyaf-kicker">Standard-Aligned Curriculum</span>
          <h2 className="biyyaf-section-title" id="biyyaf-academics-title">
            Our Academic Programs
          </h2>
          <p className="biyyaf-lead">
            We support students through the important stages of secondary
            education, helping them develop knowledge, confidence, and the
            skills needed for the future.
          </p>
        </div>

        <div className="biyyaf-programs">
          <ProgramCard className="biyyaf-program-card--lower">
            <div>
              <div className="biyyaf-program-card__labels">
                <span className="biyyaf-grade-label">Grades 9 – 10</span>
                <span className="biyyaf-label">Foundation Tier</span>
              </div>
              <h3>Lower Secondary Education</h3>
              <p>
                During Grades 9 and 10, learners consolidate core academic
                principles across analytical disciplines, solidifying critical
                reading, mathematical literacy, and empirical laboratory
                methods necessary for senior specialization.
              </p>
              <h4 className="biyyaf-program-card__subhead">
                <WebsiteIcon name="schema" />
                Curricular Core Pillars:
              </h4>
              <ul className="biyyaf-check-list">
                {lowerSecondaryPillars.map((pillar) => (
                  <li key={pillar.title}>
                    <WebsiteIcon name="check_circle" />
                    <span>
                      <strong>{pillar.title}</strong> {pillar.detail}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="biyyaf-program-card__footer">
              <WebsiteIcon name="menu_book" />
              <span>
                <strong>Standard Textbooks</strong>
                <small>Aligned with National Curriculum</small>
              </span>
              <span className="biyyaf-label">Comprehensive</span>
            </div>
          </ProgramCard>

          <ProgramCard className="biyyaf-program-card--upper">
            <div>
              <div className="biyyaf-program-card__labels">
                <span className="biyyaf-grade-label biyyaf-grade-label--gold">
                  Grades 11 – 12
                </span>
                <span className="biyyaf-label">Specialized Streams</span>
              </div>
              <h3>Upper Secondary Education</h3>
              <p>
                Upper secondary prepares scholars for the Ethiopian Secondary
                School Leaving Certificate Examination (ESSLCE) and university
                entrance. Students commit to one of two dedicated academic
                pathways.
              </p>
              <div className="biyyaf-stream">
                <h4>
                  <WebsiteIcon name="biotech" />
                  Stream A: Natural Sciences
                </h4>
                <p>
                  Physics, Organic &amp; Inorganic Chemistry, Advanced Biology,
                  Technical Mathematics, and hands-on laboratory
                  experimentation geared for Medicine, Engineering, and Tech
                  careers.
                </p>
              </div>
              <div className="biyyaf-stream">
                <h4>
                  <WebsiteIcon name="account_balance" />
                  Stream B: Social Sciences
                </h4>
                <p>
                  Economics, Socio-Economic Geography, Ethiopian History,
                  Business Fundamentals, and Analytical Humanities structured
                  for Law, Public Policy, Social Administration, and Commerce.
                </p>
              </div>
            </div>
            <div className="biyyaf-program-card__footer">
              <WebsiteIcon name="workspace_premium" />
              <span>
                <strong>ESSLCE Preparation</strong>
                <small>University Entrance Focus</small>
              </span>
              <span className="biyyaf-label">Senior Division</span>
            </div>
          </ProgramCard>
        </div>
      </div>
    </section>
  );
}
