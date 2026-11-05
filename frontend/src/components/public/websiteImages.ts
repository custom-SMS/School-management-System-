import campusPlaceholder from "../../assets/public/campus-placeholder.jpg";
import classroomPlaceholder from "../../assets/public/classroom-placeholder.jpg";
import laboratoryPlaceholder from "../../assets/public/laboratory-placeholder.jpg";

/**
 * Replace these three temporary Unsplash placeholders with verified Biyyaf
 * School photographs when they become available. The logo is from the source
 * design and is not a placeholder.
 */
export const websiteImages = {
  logo: "https://lh3.googleusercontent.com/aida-public/AB6AXuDHFrFuMEGuywZYaIlPPGJsb54g6Vaj0YndwcwXV9zAfG6QQy5mjuzZurnN5ddbUOMkrFRfYAbpADNHrMGxXVGJAAxpuR9fRSQkG2znbs4MgJwP5bri9DxZtjPlf3aQ7i7SwlbD71IHtd7R-oKeF69p2yRx0d1h06_pSOmhgisPtEkRFGM3Mnfcl3qNaPWGe82yVzj_kZ17neeJsNNUApx0HqmbToRUlxDGan0NNICBf21l8ioM3sLy6Q",
  campus: campusPlaceholder,
  classroom: classroomPlaceholder,
  laboratory: laboratoryPlaceholder,
};

export const heroSlides = [
  {
    src: websiteImages.campus,
    name: "Campus",
    alt: "Illustrative campus placeholder photo, not a photograph of Biyyaf Secondary School",
  },
  {
    src: websiteImages.classroom,
    name: "Classroom",
    alt: "Illustrative classroom placeholder photo, not a photograph of Biyyaf Secondary School",
  },
  {
    src: websiteImages.laboratory,
    name: "Laboratory",
    alt: "Illustrative laboratory placeholder photo, not a photograph of Biyyaf Secondary School",
  },
];
