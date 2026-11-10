import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { PublicWebsiteContent, PublishedWebsiteImage } from "./publicWebsiteContent";
import { websiteImageError, websiteImageSource, websiteText } from "./publicWebsiteContent";
import WebsiteIcon from "./WebsiteIcon";
import { websiteImages } from "./websiteImages";

const navigation = [
  { id: "home", label: "Home", href: "#home" },
  { id: "about", label: "About", href: "#about" },
  { id: "academics", label: "Academics", href: "#academic-programs" },
  { id: "studentLife", label: "Student Life", href: "#student-life" },
  { id: "community", label: "Community", href: "#community" },
  { id: "contact", label: "Contact", href: "#directory" },
];

interface WebsiteHeaderProps {
  content?: PublicWebsiteContent | null;
  images?: PublishedWebsiteImage[];
}

export default function WebsiteHeader({ content, images }: WebsiteHeaderProps) {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const header = content?.header;
  const logoFallbackAlt = "Biyyaf Secondary School Logo";
  const logoSrc = websiteImageSource(header?.logo, images, websiteImages.logo);
  const navItems = navigation.map((item) => ({
    ...item,
    label: websiteText(
      header?.navigation?.find((entry) => entry.id === item.id)?.label,
      item.label,
    ),
  }));

  useEffect(() => {
    const updateScrollState = () => setIsScrolled(window.scrollY > 24);
    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });

    return () => window.removeEventListener("scroll", updateScrollState);
  }, []);

  const closeMenu = () => setIsMenuOpen(false);

  return (
    <header
      className={`biyyaf-header${isScrolled ? " biyyaf-header--scrolled" : ""}`}
    >
      <div className="biyyaf-header__inner">
        <a
          aria-label={`${websiteText(header?.schoolName, "Biyyaf Secondary School")} home`}
          className="biyyaf-brand"
          href="#home"
          onClick={closeMenu}
        >
          <span className="biyyaf-brand__logo-wrap">
            <img
              alt={websiteText(header?.logo?.altText, logoFallbackAlt)}
              className="biyyaf-brand__logo"
              onError={(event) => websiteImageError(event, websiteImages.logo)}
              src={logoSrc}
            />
          </span>
          <span className="biyyaf-brand__copy">
            <span className="biyyaf-brand__name">
              {websiteText(header?.schoolName, "Biyyaf Secondary School")}
            </span>
            <span className="biyyaf-brand__location">
              <span>{websiteText(header?.location, "Bale Robe, Oromia")}</span>
              <span aria-hidden="true" className="biyyaf-brand__separator" />
              <span className="biyyaf-brand__motto">
                {websiteText(header?.tagline, "Est. Academic Excellence")}
              </span>
            </span>
          </span>
        </a>

        <nav aria-label="Main navigation" className="biyyaf-nav">
          {navItems.map((item, index) => (
            <a
              className={`biyyaf-nav__link${index === 0 ? " is-active" : ""}`}
              href={item.href}
              key={item.href}
              onClick={closeMenu}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="biyyaf-header__actions">
          <Link className="biyyaf-login-button" to="/login">
            Login
          </Link>
          <button
            aria-expanded={isMenuOpen}
            aria-label={isMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            className="biyyaf-menu-toggle"
            onClick={() => setIsMenuOpen((open) => !open)}
            type="button"
          >
            <WebsiteIcon name={isMenuOpen ? "close" : "menu"} />
          </button>
        </div>
      </div>

      {isMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="biyyaf-mobile-nav"
        >
          {navItems.map((item) => (
            <a
              className="biyyaf-mobile-nav__link"
              href={item.href}
              key={item.href}
              onClick={closeMenu}
            >
              {item.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
