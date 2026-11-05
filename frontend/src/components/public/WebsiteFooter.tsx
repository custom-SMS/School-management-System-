import WebsiteIcon from "./WebsiteIcon";
import { websiteImages } from "./websiteImages";

const footerLinks = [
  { label: "About the Academy", href: "#about" },
  { label: "Curriculum & Faculty", href: "#academic-programs" },
  { label: "Student Life & Leadership", href: "#student-life" },
  { label: "Alumni & Community", href: "#community" },
];

export default function WebsiteFooter() {
  return (
    <footer className="biyyaf-footer">
      <div className="biyyaf-container">
        <div className="biyyaf-footer__main">
          <div className="biyyaf-footer__identity">
            <a className="biyyaf-footer__brand" href="#home">
              <img
                alt="Biyyaf Secondary School Crest"
                loading="lazy"
                src={websiteImages.logo}
              />
              <span>Biyyaf Secondary School</span>
            </a>
            <strong className="biyyaf-footer__motto">
              Dream, Believe, Achieve
            </strong>
            <p>
              Nurturing intellect, civic integrity, and academic rigor in Bale
              Robe, Oromia Region. Dedicated to empowering the next generation
              of Ethiopian scholars and global leaders.
            </p>
            <span className="biyyaf-footer__accreditation">
              Accredited Institution
              <small>MoE Reg: ETH-ORO-BR-049</small>
            </span>
          </div>

          <div className="biyyaf-footer__links">
            <h2>Institutional Links</h2>
            {footerLinks.map((link) => (
              <a href={link.href} key={link.href}>
                {link.label}
              </a>
            ))}
          </div>

          <div className="biyyaf-footer__contact">
            <h2>Campus &amp; Contact</h2>
            <p>
              <WebsiteIcon name="location_on" />
              Bale Robe Central Campus, Kebele 03, Bale Robe, Oromia Region,
              Ethiopia
            </p>
            <a href="tel:+251226652410">
              <WebsiteIcon name="call" />
              +251 22 665 2410 / +251 22 665 1902
            </a>
            <a href="mailto:registrar@biyyafschool.com">
              <WebsiteIcon name="mail" />
              registrar@biyyafschool.com
            </a>
            <p>
              <WebsiteIcon name="schedule" />
              Monday – Friday: 8:00 AM – 5:00 PM EAT
            </p>
          </div>
        </div>

        <div className="biyyaf-footer__bottom">
          <span>
            © 2025 Biyyaf Secondary School. Bale Robe, Oromia. All rights
            reserved.
          </span>
          <a href="#directory">School Information</a>
        </div>
      </div>
    </footer>
  );
}
