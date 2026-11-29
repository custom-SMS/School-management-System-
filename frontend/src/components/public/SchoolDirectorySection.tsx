import WebsiteIcon from "./WebsiteIcon";
import type { PublicWebsiteContent } from "./publicWebsiteContent";
import { websiteText } from "./publicWebsiteContent";

const directoryDetails = [
  {
    id: "location",
    icon: "location_on",
    label: "Campus Location",
    value: "Bale Robe Central Campus, Kebele 03, Bale Robe, Oromia Region, Ethiopia",
    secondary: null,
    href: null,
  },
  {
    id: "telephone",
    icon: "call",
    label: "Official Telephone",
    value: "+251 900 1233",
    secondary: "Direct Registrar Desk (8 AM – 5 PM EAT)",
    href: "tel:+2519001233",
  },
  {
    id: "email",
    icon: "mail",
    label: "Electronic Mail",
    value: "info@select.et",
    secondary: "info@biyyafschool.com",
    href: "mailto:info@select.et",
  },
  {
    id: "website",
    icon: "language",
    label: "Web Domain",
    value: "www.biyyafschool.com",
    secondary: "Official Institutional Portal",
    href: "https://www.biyyafschool.com",
  },
];

interface SchoolDirectorySectionProps {
  content?: PublicWebsiteContent | null;
}

export default function SchoolDirectorySection({ content }: SchoolDirectorySectionProps) {
  const directory = content?.directory;
  const portal = directory?.portal;
  const contacts = directoryDetails.map((fallback) => {
    const item = directory?.contacts?.find((contact) => contact.id === fallback.id);
    return {
      ...fallback,
      label: websiteText(item?.label, fallback.label),
      value: websiteText(item?.value, fallback.value),
      secondary: websiteText(item?.secondary, fallback.secondary || ""),
      href: websiteText(item?.href, fallback.href || ""),
    };
  });

  return (
    <section
      aria-labelledby="biyyaf-directory-title"
      className="biyyaf-section"
      id="directory"
    >
      <div className="biyyaf-container">
        <div className="biyyaf-section-intro biyyaf-directory-intro">
          <span className="biyyaf-kicker">
            {websiteText(directory?.kicker, "Administrative Directory")}
          </span>
          <h2 className="biyyaf-section-title" id="biyyaf-directory-title">
            {websiteText(directory?.heading, "Official School Information")}
          </h2>
          <p className="biyyaf-lead">
            {websiteText(
              directory?.introduction,
              "Verified institutional details, contacts, and accredited registry for students, parents, and administrative partners.",
            )}
          </p>
        </div>

        <div className="biyyaf-directory-grid">
          <div className="biyyaf-directory-card">
            <div className="biyyaf-directory-card__heading">
              <span className="biyyaf-directory-card__crest">
                <WebsiteIcon name="account_balance" />
              </span>
              <span>
                <span className="biyyaf-label">
                  {websiteText(directory?.schoolLabel, "Secondary Academic Registry")}
                </span>
                <h3>{websiteText(directory?.schoolName, "Biyyaf Secondary School")}</h3>
                <span>
                  {websiteText(
                    directory?.accreditation,
                    "Oromia Education Bureau Accredited Institution",
                  )}
                </span>
              </span>
            </div>
            <div className="biyyaf-directory-details">
              {contacts.map((detail) => {
                const [locationTitle, ...locationAddress] = detail.id === "location"
                  ? detail.value.split(", ")
                  : [detail.value];
                const secondary = detail.secondary
                  || locationAddress.join(", ");
                const isSecondaryEmail = detail.id === "email"
                  && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(secondary);
                return (
                <div className="biyyaf-directory-detail" key={detail.label}>
                  <span className="biyyaf-directory-detail__icon">
                    <WebsiteIcon name={detail.icon} />
                  </span>
                  <span className="biyyaf-directory-detail__content">
                    <span className="biyyaf-label">{detail.label}</span>
                    {detail.href ? (
                      <a className="biyyaf-contact-primary" href={detail.href}>
                        {detail.id === "location" ? locationTitle : detail.value}
                      </a>
                    ) : (
                      <strong>{detail.id === "location" ? locationTitle : detail.value}</strong>
                    )}
                    {secondary && (isSecondaryEmail ? (
                      <a href={`mailto:${secondary}`}>{secondary}</a>
                    ) : (
                      <span>{secondary}</span>
                    ))}
                  </span>
                </div>
                );
              })}
            </div>
          </div>

          <aside className="biyyaf-portal-card">
            <span className="biyyaf-portal-card__label">
              <WebsiteIcon name="vpn_key" />
              {websiteText(portal?.label, "Direct Access")}
            </span>
            <h3>
              {websiteText(portal?.title, "Student & Faculty Learning Portal")}
            </h3>
            <p>
              {websiteText(
                portal?.description,
                "Access digital modules, lecture syllabi, semester schedules, examination records, and institutional communications via the centralized portal.",
              )}
            </p>
            <div className="biyyaf-portal-card__status">
              <span className="biyyaf-status-dot" />
              <span>
                <strong>{websiteText(portal?.status, "System Operational")}</strong>
                <small>{websiteText(portal?.platform, "Kellem LMS Platform")}</small>
              </span>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
