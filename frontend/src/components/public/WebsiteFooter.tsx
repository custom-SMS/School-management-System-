import WebsiteIcon from "./WebsiteIcon";
import type { PublicWebsiteContent, PublishedWebsiteImage } from "./publicWebsiteContent";
import {
  websiteImageError,
  websiteImageSource,
  websiteItems,
  websiteText,
} from "./publicWebsiteContent";
import { websiteImages } from "./websiteImages";

const footerLinks = [
  { id: "about", label: "About the Academy", href: "#about" },
  { id: "academics", label: "Curriculum & Faculty", href: "#academic-programs" },
  { id: "studentLife", label: "Student Life & Leadership", href: "#student-life" },
  { id: "community", label: "Alumni & Community", href: "#community" },
];

const footerHrefById: Record<string, string> = Object.fromEntries(
  footerLinks.map(({ id, href }) => [id, href]),
);

interface WebsiteFooterProps {
  content?: PublicWebsiteContent | null;
  images?: PublishedWebsiteImage[];
}

export default function WebsiteFooter({ content, images }: WebsiteFooterProps) {
  const footer = content?.footer;
  const links = websiteItems(footer?.links, footerLinks);
  const socialLinks = footer?.socialLinks || [];
  const logoFallbackAlt = "Biyyaf Secondary School Crest";
  const telephone = websiteText(
    footer?.telephone,
    "+251 22 665 2410 / +251 22 665 1902",
  );
  const email = websiteText(footer?.email, "registrar@biyyafschool.com");

  return (
    <footer className="biyyaf-footer">
      <div className="biyyaf-container">
        <div className="biyyaf-footer__main">
          <div className="biyyaf-footer__identity">
            <a className="biyyaf-footer__brand" href="#home">
              <img
                alt={websiteText(footer?.logo?.altText, logoFallbackAlt)}
                loading="lazy"
                onError={(event) => websiteImageError(event, websiteImages.logo)}
                src={websiteImageSource(footer?.logo, images, websiteImages.logo)}
              />
              <span>{websiteText(footer?.brandName, "Biyyaf Secondary School")}</span>
            </a>
            <strong className="biyyaf-footer__motto">
              {websiteText(footer?.motto, "Dream, Believe, Achieve")}
            </strong>
            <p>
              {websiteText(
                footer?.description,
                "Nurturing intellect, civic integrity, and academic rigor in Bale Robe, Oromia Region. Dedicated to empowering the next generation of Ethiopian scholars and global leaders.",
              )}
            </p>
            <span className="biyyaf-footer__accreditation">
              {websiteText(footer?.accreditation, "Accredited Institution")}
              <small>{websiteText(footer?.registration, "MoE Reg: ETH-ORO-BR-049")}</small>
            </span>
          </div>

          <div className="biyyaf-footer__links">
            <h2>{websiteText(footer?.linksHeading, "Institutional Links")}</h2>
            {links.map((link, index) => {
              const fallback = footerLinks.find((item) => item.id === link.id)
                || footerLinks[index]
                || footerLinks[0];
              return (
              <a href={footerHrefById[link.id || ""] || fallback.href} key={link.id || fallback.id}>
                {websiteText(link.label, fallback.label)}
              </a>
              );
            })}
            {socialLinks.length > 0 && (
              <nav aria-label="Social media" className="biyyaf-footer__links">
                {socialLinks.map((link, index) => {
                  if (!link.href?.trim() || !link.label?.trim()) return null;
                  return (
                  <a
                    href={link.href}
                    key={`${link.id || "social"}-${index}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {link.label}
                  </a>
                  );
                })}
              </nav>
            )}
          </div>

          <div className="biyyaf-footer__contact">
            <h2>{websiteText(footer?.contactHeading, "Campus & Contact")}</h2>
            <p>
              <WebsiteIcon name="location_on" />
              {websiteText(
                footer?.location,
                "Bale Robe Central Campus, Kebele 03, Bale Robe, Oromia Region, Ethiopia",
              )}
            </p>
            <a href={`tel:${telephone.replace(/[^\d+]/g, "")}`}>
              <WebsiteIcon name="call" />
              {telephone}
            </a>
            <a href={`mailto:${email}`}>
              <WebsiteIcon name="mail" />
              {email}
            </a>
            <p>
              <WebsiteIcon name="schedule" />
              {websiteText(footer?.hours, "Monday – Friday: 8:00 AM – 5:00 PM EAT")}
            </p>
          </div>
        </div>

        <div className="biyyaf-footer__bottom">
          <span>{websiteText(
            footer?.copyright,
            "© 2025 Biyyaf Secondary School. Bale Robe, Oromia. All rights reserved.",
          )}</span>
          <a href="#directory">
            {websiteText(footer?.informationLinkLabel, "School Information")}
          </a>
        </div>
      </div>
    </footer>
  );
}
