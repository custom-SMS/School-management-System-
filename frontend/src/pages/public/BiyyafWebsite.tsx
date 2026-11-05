import AboutSection from "../../components/public/AboutSection";
import AcademicProgramsSection from "../../components/public/AcademicProgramsSection";
import CommunitySection from "../../components/public/CommunitySection";
import HeroSection from "../../components/public/HeroSection";
import SchoolDirectorySection from "../../components/public/SchoolDirectorySection";
import StudentLifeSection from "../../components/public/StudentLifeSection";
import WebsiteFooter from "../../components/public/WebsiteFooter";
import WebsiteHeader from "../../components/public/WebsiteHeader";
import "./biyyaf-website.css";

export default function BiyyafWebsite() {
  return (
    <div className="biyyaf-site">
      <WebsiteHeader />
      <main className="biyyaf-main">
        <HeroSection />
        <AboutSection />
        <AcademicProgramsSection />
        <StudentLifeSection />
        <CommunitySection />
        <SchoolDirectorySection />
      </main>
      <WebsiteFooter />
    </div>
  );
}
