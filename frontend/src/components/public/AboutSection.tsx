import type { PublicWebsiteContent, PublishedWebsiteImage } from "./publicWebsiteContent";
import {
  websiteImageError,
  websiteImageSource,
  websiteItems,
  websiteText,
} from "./publicWebsiteContent";
import WebsiteIcon from "./WebsiteIcon";
import { websiteImages } from "./websiteImages";

const values = [
  {
    id: "ethical-citizenship",
    icon: "psychology",
    title: "Ethical Citizenship",
    description: "Fostering integrity, civic responsibility, and pride in community roots.",
  },
  {
    id: "empirical-inquiry",
    icon: "science",
    title: "Empirical Inquiry",
    description: "Grounding knowledge in scientific method, observation, and rigorous analysis.",
  },
];

const defaultParagraphs = [
  "Biyyaf Secondary School is situated in the Bale highlands of the Oromia Region, dedicated to empowering young minds during their most defining developmental years. We believe education extends far beyond memorization—it is the careful cultivation of intellect, conscience, and purpose.",
];
const defaultImageCaption = "Collaborative Scholarship. Illustrative classroom placeholder; not a Biyyaf School photo.";

interface AboutSectionProps {
  content?: PublicWebsiteContent | null;
  images?: PublishedWebsiteImage[];
}

export default function AboutSection({ content, images }: AboutSectionProps) {
  const about = content?.about;
  const paragraphs = websiteItems(about?.paragraphs, defaultParagraphs);
  const valueItems = websiteItems(about?.values, values);
  const caption = websiteText(about?.imageCaption, defaultImageCaption);
  const captionSeparator = caption.indexOf(". ");
  const captionTitle = captionSeparator >= 0
    ? caption.slice(0, captionSeparator)
    : caption;
  const captionDetail = captionSeparator >= 0
    ? caption.slice(captionSeparator + 2)
    : "";

  return (
    <section aria-labelledby="biyyaf-about-title" className="biyyaf-section biyyaf-about" id="about">
      <div className="biyyaf-container biyyaf-about__grid">
        <figure className="biyyaf-about__image-wrap">
          <img
            alt={websiteText(
              about?.image?.altText,
              "Illustrative classroom placeholder photo, not a photograph of Biyyaf Secondary School",
            )}
            className="biyyaf-about__image"
            loading="lazy"
            onError={(event) => websiteImageError(event, websiteImages.classroom)}
            src={websiteImageSource(about?.image, images, websiteImages.classroom)}
          />
          <figcaption className="biyyaf-about__caption">
            <WebsiteIcon name="local_library" />
            <span>
              <strong>{captionTitle}</strong>
              {captionDetail && (
                <span className="biyyaf-image-note">{captionDetail}</span>
              )}
            </span>
          </figcaption>
        </figure>

        <div className="biyyaf-about__content">
          <span className="biyyaf-kicker">
            {websiteText(about?.kicker, "Who We Are & Our Mandate")}
          </span>
          <h2 className="biyyaf-section-title" id="biyyaf-about-title">
            {websiteText(about?.heading, "An Institution of Purpose & Character")}
          </h2>
          {paragraphs.map((paragraph, index) => (
            <p className="biyyaf-lead" key={`${index}-${paragraph}`}>
              {websiteText(paragraph, defaultParagraphs[index] || defaultParagraphs[0])}
            </p>
          ))}

          <div className="biyyaf-motto">
            <div className="biyyaf-motto__heading">
              <span className="biyyaf-icon-wrap">
                <WebsiteIcon name="verified" />
              </span>
              <span>
                <span className="biyyaf-label">
                  {websiteText(about?.mottoLabel, "Institutional Motto")}
                </span>
                <strong>“{websiteText(about?.motto, "Dream, Believe, Achieve")}”</strong>
              </span>
            </div>
            <p>
              {websiteText(
                about?.mottoDescription,
                "Every student is challenged to set ambitious academic horizons, believe steadfastly in their capability, and work diligently with integrity to achieve meaningful national and global impact.",
              )}
            </p>
          </div>

          <div className="biyyaf-values">
            {valueItems.map((item, index) => {
              const fallback = values.find((value) => value.id === item.id)
                || values[index]
                || values[0];
              return (
                <article className="biyyaf-value-card" key={item.id || fallback.id}>
                  <WebsiteIcon name={fallback.icon} />
                  <h3>{websiteText(item.title, fallback.title)}</h3>
                  <p>{websiteText(item.description, fallback.description)}</p>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
