import { useEffect, useState } from "react";
import type { PublicWebsiteContent, PublishedWebsiteImage } from "./publicWebsiteContent";
import {
  websiteImageError,
  websiteImageSource,
  websiteItems,
  websiteText,
} from "./publicWebsiteContent";
import WebsiteIcon from "./WebsiteIcon";
import { heroSlides } from "./websiteImages";

const principles = [
  { id: "faith", icon: "school", title: "Faith & Moral Values", detail: "Ethical Roots" },
  { id: "knowledge", icon: "menu_book", title: "Knowledge & Rigor", detail: "Grades 9 – 12" },
  { id: "character", icon: "workspace_premium", title: "Character & Leadership", detail: "Empowerment" },
  { id: "civic", icon: "volunteer_activism", title: "Civic Service", detail: "Community First" },
];

const fallbackSlides = heroSlides.map((slide, index) => ({
  ...slide,
  id: ["campus", "classroom", "laboratory"][index],
}));

interface HeroSectionProps {
  content?: PublicWebsiteContent | null;
  images?: PublishedWebsiteImage[];
}

export default function HeroSection({ content, images }: HeroSectionProps) {
  const [activeSlide, setActiveSlide] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const isPaused = isHovered || isFocused;
  const hero = content?.hero;
  const slides = websiteItems(hero?.slides, fallbackSlides).map((slide, index) => {
    const fallback = fallbackSlides.find((item) => item.id === slide.id)
      || fallbackSlides[index]
      || fallbackSlides[0];
    return {
      id: slide.id || fallback.id,
      name: websiteText(slide.name, fallback.name),
      alt: websiteText(slide.image?.altText, fallback.alt),
      src: websiteImageSource(slide.image, images, fallback.src),
      fallbackSrc: fallback.src,
    };
  });
  const activeSlideIndex = Math.min(activeSlide, slides.length - 1);
  const active = slides[activeSlideIndex];
  const principleItems = websiteItems(hero?.principles, principles);
  const principleIcons: Record<string, string> = Object.fromEntries(
    principles.map(({ id, icon }) => [id, icon]),
  );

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
      setActiveSlide((current) => (current + 1) % slides.length);
    }, 5500);

    return () => window.clearInterval(timer);
  }, [isPaused, prefersReducedMotion, slides.length]);

  const showPreviousSlide = () => {
    setActiveSlide(
      (current) => (current - 1 + slides.length) % slides.length,
    );
  };

  const showNextSlide = () => {
    setActiveSlide((current) => (current + 1) % slides.length);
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
        {slides.map((slide, index) => (
          <img
            alt={index === activeSlideIndex ? slide.alt : ""}
            aria-hidden={index !== activeSlideIndex}
            className={`biyyaf-hero__image${index === activeSlideIndex ? " biyyaf-hero__image--active" : ""}`}
            fetchPriority={index === 0 ? "high" : "auto"}
            key={slide.id}
            onError={(event) => websiteImageError(event, slide.fallbackSrc)}
            src={slide.src}
          />
        ))}
      </div>
      <span className="biyyaf-image-note biyyaf-hero__image-note">
        {active.src === active.fallbackSrc
          ? `Illustrative ${active.name.toLowerCase()} placeholder`
          : active.name}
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
          {slides.map((slide, index) => (
            <button
              aria-current={index === activeSlideIndex ? "true" : undefined}
              aria-label={`Show ${slide.name.toLowerCase()} background`}
              className={`biyyaf-hero__indicator${index === activeSlideIndex ? " biyyaf-hero__indicator--active" : ""}`}
              key={slide.id}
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
          <span>
            {websiteText(
              hero?.eyebrow,
              "Knowledge • Character • Excellence — Bale Robe, Oromia",
            )}
          </span>
        </div>
        <span className="biyyaf-accreditation">
          {websiteText(hero?.accreditationLabel, "MoE Accredited")}
        </span>
        <h1 id="biyyaf-hero-title">
          {websiteText(hero?.heading, "Learning Today. Leading Tomorrow.")}
        </h1>
        <p className="biyyaf-hero__description">
          {websiteText(
            hero?.description,
            "A place where learning, character, and possibility come together in the highland heart of Bale Robe. Grounded in rigor, inspired by community fellowship, and dedicated to scholarly discovery.",
          )}
        </p>
        <div className="biyyaf-hero__actions">
          <a className="biyyaf-button biyyaf-button--gold" href="#academic-programs">
            {websiteText(hero?.primaryButtonLabel, "Explore Our School")}
            <WebsiteIcon name="arrow_downward" />
          </a>
          <a className="biyyaf-button biyyaf-button--outline" href="#student-life">
            {websiteText(hero?.secondaryButtonLabel, "Discover Student Life")}
            <WebsiteIcon name="arrow_forward" />
          </a>
        </div>
      </div>
      <div aria-label="School principles" className="biyyaf-principles">
        {principleItems.map((principle, index) => {
          const fallback = principles.find((item) => item.id === principle.id)
            || principles[index]
            || principles[0];
          return (
          <div className="biyyaf-principle" key={principle.id || fallback.id}>
            <WebsiteIcon name={principleIcons[principle.id || ""] || fallback.icon} />
            <div>
              <h2>{websiteText(principle.title, fallback.title)}</h2>
              <p>{websiteText(principle.detail, fallback.detail)}</p>
            </div>
          </div>
          );
        })}
      </div>
    </section>
  );
}
