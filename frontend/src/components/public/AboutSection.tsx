import WebsiteIcon from "./WebsiteIcon";
import { websiteImages } from "./websiteImages";

export default function AboutSection() {
  return (
    <section aria-labelledby="biyyaf-about-title" className="biyyaf-section biyyaf-about" id="about">
      <div className="biyyaf-container biyyaf-about__grid">
        <figure className="biyyaf-about__image-wrap">
          <img
            alt="Illustrative classroom placeholder photo, not a photograph of Biyyaf Secondary School"
            className="biyyaf-about__image"
            loading="lazy"
            src={websiteImages.classroom}
          />
          <figcaption className="biyyaf-about__caption">
            <WebsiteIcon name="local_library" />
            <span>
              <strong>Collaborative Scholarship</strong>
              <span className="biyyaf-image-note">
                Illustrative classroom placeholder; not a Biyyaf School photo.
              </span>
            </span>
          </figcaption>
        </figure>

        <div className="biyyaf-about__content">
          <span className="biyyaf-kicker">Who We Are &amp; Our Mandate</span>
          <h2 className="biyyaf-section-title" id="biyyaf-about-title">
            An Institution of Purpose &amp; Character
          </h2>
          <p className="biyyaf-lead">
            Biyyaf Secondary School is situated in the Bale highlands of the
            Oromia Region, dedicated to empowering young minds during their
            most defining developmental years. We believe education extends far
            beyond memorization—it is the careful cultivation of intellect,
            conscience, and purpose.
          </p>

          <div className="biyyaf-motto">
            <div className="biyyaf-motto__heading">
              <span className="biyyaf-icon-wrap">
                <WebsiteIcon name="verified" />
              </span>
              <span>
                <span className="biyyaf-label">Institutional Motto</span>
                <strong>“Dream, Believe, Achieve”</strong>
              </span>
            </div>
            <p>
              Every student is challenged to set ambitious academic horizons,
              believe steadfastly in their capability, and work diligently with
              integrity to achieve meaningful national and global impact.
            </p>
          </div>

          <div className="biyyaf-values">
            <article className="biyyaf-value-card">
              <WebsiteIcon name="psychology" />
              <h3>Ethical Citizenship</h3>
              <p>
                Fostering integrity, civic responsibility, and pride in
                community roots.
              </p>
            </article>
            <article className="biyyaf-value-card">
              <WebsiteIcon name="science" />
              <h3>Empirical Inquiry</h3>
              <p>
                Grounding knowledge in scientific method, observation, and
                rigorous analysis.
              </p>
            </article>
          </div>
        </div>
      </div>
    </section>
  );
}
