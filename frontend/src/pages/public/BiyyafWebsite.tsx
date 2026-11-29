import AboutSection from "../../components/public/AboutSection";
import AcademicProgramsSection from "../../components/public/AcademicProgramsSection";
import CommunitySection from "../../components/public/CommunitySection";
import HeroSection from "../../components/public/HeroSection";
import SchoolDirectorySection from "../../components/public/SchoolDirectorySection";
import StudentLifeSection from "../../components/public/StudentLifeSection";
import WebsiteFooter from "../../components/public/WebsiteFooter";
import WebsiteHeader from "../../components/public/WebsiteHeader";
import { usePublishedWebsiteQuery } from "../../queries/websiteCmsQueries";
import "./biyyaf-website.css";

export default function BiyyafWebsite() {
  const { data: publishedWebsite } = usePublishedWebsiteQuery();
  const content = publishedWebsite?.published ? publishedWebsite.content : null;
  const images = publishedWebsite?.published ? publishedWebsite.images : undefined;

  return (
    <div className="biyyaf-site">
      <WebsiteHeader content={content} images={images} />
      <main className="biyyaf-main">
        <HeroSection content={content} images={images} />
        <AboutSection content={content} images={images} />
        <AcademicProgramsSection content={content} />
        <StudentLifeSection content={content} images={images} />
        <CommunitySection content={content} />
        <SchoolDirectorySection content={content} />
      </main>
      <WebsiteFooter content={content} images={images} />
    </div>
  );
}
