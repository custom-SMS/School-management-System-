import { useEffect, useState } from "react";
import WebsiteIcon from "./WebsiteIcon";
import { heroSlides } from "./websiteImages";

const principles = [
  { icon: "school", title: "Faith & Moral Values", detail: "Ethical Roots" },
  { icon: "menu_book", title: "Knowledge & Rigor", detail: "Grades 9 – 12" },
  { icon: "workspace_premium", title: "Character & Leadership", detail: "Empowerment" },
  { icon: "volunteer_activism", title: "Civic Service", detail: "Community First" },
];

export default function HeroSection() {
  const [activeSlide, setActiveSlide] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const isPaused = isHovered || isFocused;

  useEffect(() => {
    const motionPreference = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    const updateMotionPreference = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };

    motionPreference.addEventListener("change", updateMotionPreference);
    return () =>
      motionPreference.removeEventListener("change", updateMotionPreference);
  }, []);

  useEffect(() => {
    if (isPaused || prefersReducedMotion) return;

    const timer = window.setInterval(() => {
      setActiveSlide((current) => (current + 1) % heroSlides.length);
    }, 5500);

    return () => window.clearInterval(timer);
  }, [isPaused, prefersReducedMotion]);

  const showPreviousSlide = () => {
    setActiveSlide(
      (current) => (current - 1 + heroSlides.length) % heroSlides.length,
    );
  };

  const showNextSlide = () => {
    setActiveSlide((current) => (current + 1) % heroSlides.length);
  };

  return (
    <section
      aria-labelledby="biyyaf-hero-title"
      className="biyyaf-hero"
      id="home"
      onBlurCapture={() => setIsFocused(false)}
      onFocusCapture={() => setIsFocused(true)}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div aria-live="off" className="biyyaf-hero__slides">
        {heroSlides.map((slide, index) => (
          <img
            alt={index === activeSlide ? slide.alt : ""}
            aria-hidden={index !== activeSlide}
            className={`biyyaf-hero__image${index === activeSlide ? " biyyaf-hero__image--active" : ""}`}
            fetchPriority={index === 0 ? "high" : "auto"}
            key={slide.name}
            src={slide.src}
          />
        ))}
      </div>
      <span className="biyyaf-image-note biyyaf-hero__image-note">
        Illustrative {heroSlides[activeSlide].name.toLowerCase()} placeholder
      </span>
      <div
        aria-label="Hero background slideshow controls"
        className="biyyaf-hero__slideshow-controls"
        role="group"
      >
        <button
          aria-label="Previous background image"
          className="biyyaf-hero__arrow"
          onClick={showPreviousSlide}
          type="button"
        >
          <WebsiteIcon name="chevron_left" />
        </button>
        <div aria-label="Choose background image" className="biyyaf-hero__indicators" role="group">
          {heroSlides.map((slide, index) => (
            <button
              aria-current={index === activeSlide ? "true" : undefined}
              aria-label={`Show ${slide.name.toLowerCase()} background`}
              className={`biyyaf-hero__indicator${index === activeSlide ? " biyyaf-hero__indicator--active" : ""}`}
              key={slide.name}
              onClick={() => setActiveSlide(index)}
              type="button"
            />
          ))}
        </div>
        <button
          aria-label="Next background image"
          className="biyyaf-hero__arrow"
          onClick={showNextSlide}
          type="button"
        >
          <WebsiteIcon name="chevron_right" />
        </button>
      </div>
      <div className="biyyaf-hero__content">
        <div className="biyyaf-hero__eyebrow">
          <WebsiteIcon name="school" />
          <span>Knowledge • Character • Excellence — Bale Robe, Oromia</span>
        </div>
        <span className="biyyaf-accreditation">MoE Accredited</span>
        <h1 id="biyyaf-hero-title">Learning Today. Leading Tomorrow.</h1>
        <p className="biyyaf-hero__description">
          A place where learning, character, and possibility come together in
          the highland heart of Bale Robe. Grounded in rigor, inspired by
          community fellowship, and dedicated to scholarly discovery.
        </p>
        <div className="biyyaf-hero__actions">
          <a className="biyyaf-button biyyaf-button--gold" href="#academic-programs">
            Explore Our School
            <WebsiteIcon name="arrow_downward" />
          </a>
          <a className="biyyaf-button biyyaf-button--outline" href="#student-life">
            Discover Student Life
            <WebsiteIcon name="arrow_forward" />
          </a>
        </div>
      </div>
      <div aria-label="School principles" className="biyyaf-principles">
        {principles.map((principle) => (
          <div className="biyyaf-principle" key={principle.title}>
            <WebsiteIcon name={principle.icon} />
            <div>
              <h2>{principle.title}</h2>
              <p>{principle.detail}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
