import WebsiteIcon from "./WebsiteIcon";

const directoryDetails = [
  {
    icon: "location_on",
    label: "Campus Location",
    content: (
      <>
        <strong>Bale Robe Central Campus</strong>
        <span>Kebele 03, Bale Robe, Oromia Region, Ethiopia</span>
      </>
    ),
  },
  {
    icon: "call",
    label: "Official Telephone",
    content: (
      <>
        <a className="biyyaf-contact-primary" href="tel:+2519001233">
          +251 900 1233
        </a>
        <span>Direct Registrar Desk (8 AM – 5 PM EAT)</span>
      </>
    ),
  },
  {
    icon: "mail",
    label: "Electronic Mail",
    content: (
      <>
        <a className="biyyaf-contact-primary" href="mailto:info@select.et">
          info@select.et
        </a>
        <a href="mailto:info@biyyafschool.com">info@biyyafschool.com</a>
      </>
    ),
  },
  {
    icon: "language",
    label: "Web Domain",
    content: (
      <>
        <a className="biyyaf-contact-primary" href="https://www.biyyafschool.com">
          www.biyyafschool.com
        </a>
        <span>Official Institutional Portal</span>
      </>
    ),
  },
];

export default function SchoolDirectorySection() {
  return (
    <section
      aria-labelledby="biyyaf-directory-title"
      className="biyyaf-section"
      id="directory"
    >
      <div className="biyyaf-container">
        <div className="biyyaf-section-intro biyyaf-directory-intro">
          <span className="biyyaf-kicker">Administrative Directory</span>
          <h2 className="biyyaf-section-title" id="biyyaf-directory-title">
            Official School Information
          </h2>
          <p className="biyyaf-lead">
            Verified institutional details, contacts, and accredited registry
            for students, parents, and administrative partners.
          </p>
        </div>

        <div className="biyyaf-directory-grid">
          <div className="biyyaf-directory-card">
            <div className="biyyaf-directory-card__heading">
              <span className="biyyaf-directory-card__crest">
                <WebsiteIcon name="account_balance" />
              </span>
              <span>
                <span className="biyyaf-label">Secondary Academic Registry</span>
                <h3>Biyyaf Secondary School</h3>
                <span>Oromia Education Bureau Accredited Institution</span>
              </span>
            </div>
            <div className="biyyaf-directory-details">
              {directoryDetails.map((detail) => (
                <div className="biyyaf-directory-detail" key={detail.label}>
                  <span className="biyyaf-directory-detail__icon">
                    <WebsiteIcon name={detail.icon} />
                  </span>
                  <span className="biyyaf-directory-detail__content">
                    <span className="biyyaf-label">{detail.label}</span>
                    {detail.content}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <aside className="biyyaf-portal-card">
            <span className="biyyaf-portal-card__label">
              <WebsiteIcon name="vpn_key" />
              Direct Access
            </span>
            <h3>Student &amp; Faculty Learning Portal</h3>
            <p>
              Access digital modules, lecture syllabi, semester schedules,
              examination records, and institutional communications via the
              centralized portal.
            </p>
            <div className="biyyaf-portal-card__status">
              <span className="biyyaf-status-dot" />
              <span>
                <strong>System Operational</strong>
                <small>Kellem LMS Platform</small>
              </span>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
