import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import WebsiteIcon from "./WebsiteIcon";
import { websiteImages } from "./websiteImages";

const navigation = [
  { label: "Home", href: "#home" },
  { label: "About", href: "#about" },
  { label: "Academics", href: "#academic-programs" },
  { label: "Student Life", href: "#student-life" },
  { label: "Community", href: "#community" },
  { label: "Contact", href: "#directory" },
];

export default function WebsiteHeader() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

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
          aria-label="Biyyaf Secondary School home"
          className="biyyaf-brand"
          href="#home"
          onClick={closeMenu}
        >
          <span className="biyyaf-brand__logo-wrap">
            <img
              alt="Biyyaf Secondary School Logo"
              className="biyyaf-brand__logo"
              src={websiteImages.logo}
            />
          </span>
          <span className="biyyaf-brand__copy">
            <span className="biyyaf-brand__name">Biyyaf Secondary School</span>
            <span className="biyyaf-brand__location">
              <span>Bale Robe, Oromia</span>
              <span aria-hidden="true" className="biyyaf-brand__separator" />
              <span className="biyyaf-brand__motto">
                Est. Academic Excellence
              </span>
            </span>
          </span>
        </a>

        <nav aria-label="Main navigation" className="biyyaf-nav">
          {navigation.map((item, index) => (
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
          {navigation.map((item) => (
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
