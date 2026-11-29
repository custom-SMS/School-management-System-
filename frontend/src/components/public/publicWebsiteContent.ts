import type { SyntheticEvent } from "react";

export interface PublicWebsiteImageValue {
  assetId?: string | null;
  altText?: string | null;
  isEnabled?: boolean;
}

export interface PublishedWebsiteImage {
  assetId: string;
  secureUrl: string;
}

export interface PublicWebsiteContent {
  header?: {
    logo?: PublicWebsiteImageValue | null;
    schoolName?: string | null;
    location?: string | null;
    tagline?: string | null;
    navigation?: Array<{ id?: string; label?: string | null }> | null;
  } | null;
  hero?: {
    eyebrow?: string | null;
    accreditationLabel?: string | null;
    heading?: string | null;
    description?: string | null;
    primaryButtonLabel?: string | null;
    secondaryButtonLabel?: string | null;
    slides?: Array<{
      id?: string;
      name?: string | null;
      image?: PublicWebsiteImageValue | null;
    }> | null;
    principles?: Array<{
      id?: string;
      title?: string | null;
      detail?: string | null;
    }> | null;
  } | null;
  about?: {
    kicker?: string | null;
    heading?: string | null;
    paragraphs?: Array<string | null> | null;
    image?: PublicWebsiteImageValue | null;
    imageCaption?: string | null;
    mottoLabel?: string | null;
    motto?: string | null;
    mottoDescription?: string | null;
    values?: Array<{
      id?: string;
      title?: string | null;
      description?: string | null;
    }> | null;
  } | null;
  academics?: {
    kicker?: string | null;
    heading?: string | null;
    introduction?: string | null;
    lowerSecondary?: {
      gradeLabel?: string | null;
      tierLabel?: string | null;
      title?: string | null;
      description?: string | null;
      pillarsHeading?: string | null;
      pillars?: Array<{
        id?: string;
        title?: string | null;
        detail?: string | null;
      }> | null;
      footerTitle?: string | null;
      footerDescription?: string | null;
      footerLabel?: string | null;
    } | null;
    upperSecondary?: {
      gradeLabel?: string | null;
      tierLabel?: string | null;
      title?: string | null;
      description?: string | null;
      streams?: Array<{
        id?: string;
        title?: string | null;
        description?: string | null;
      }> | null;
      footerTitle?: string | null;
      footerDescription?: string | null;
      footerLabel?: string | null;
    } | null;
  } | null;
  studentLife?: {
    kicker?: string | null;
    heading?: string | null;
    introduction?: string | null;
    badge?: string | null;
    feature?: {
      image?: PublicWebsiteImageValue | null;
      kicker?: string | null;
      imageCaption?: string | null;
      title?: string | null;
      description?: string | null;
    } | null;
    features?: Array<{
      id?: string;
      title?: string | null;
      description?: string | null;
    }> | null;
  } | null;
  community?: {
    kicker?: string | null;
    heading?: string | null;
    introduction?: string | null;
    pillars?: Array<{
      id?: string;
      label?: string | null;
      title?: string | null;
      description?: string | null;
      value?: string | null;
    }> | null;
  } | null;
  directory?: {
    kicker?: string | null;
    heading?: string | null;
    introduction?: string | null;
    schoolLabel?: string | null;
    schoolName?: string | null;
    accreditation?: string | null;
    contacts?: Array<{
      id?: string;
      label?: string | null;
      value?: string | null;
      secondary?: string | null;
      href?: string | null;
    }> | null;
    portal?: {
      label?: string | null;
      title?: string | null;
      description?: string | null;
      status?: string | null;
      platform?: string | null;
    } | null;
  } | null;
  footer?: {
    logo?: PublicWebsiteImageValue | null;
    brandName?: string | null;
    motto?: string | null;
    description?: string | null;
    accreditation?: string | null;
    registration?: string | null;
    linksHeading?: string | null;
    links?: Array<{ id?: string; label?: string | null }> | null;
    contactHeading?: string | null;
    location?: string | null;
    telephone?: string | null;
    email?: string | null;
    hours?: string | null;
    copyright?: string | null;
    informationLinkLabel?: string | null;
    socialLinks?: Array<{ id?: string; label?: string | null; href?: string | null }> | null;
  } | null;
}

export function websiteText(
  value: string | null | undefined,
  fallback: string,
): string {
  return typeof value === "string" && value.trim() ? value : fallback;
}

export function websiteItems<T>(
  value: T[] | null | undefined,
  fallback: T[],
): T[] {
  return Array.isArray(value) && value.length > 0 ? value : fallback;
}

export function websiteImageSource(
  image: PublicWebsiteImageValue | null | undefined,
  publishedImages: PublishedWebsiteImage[] | undefined,
  fallback: string,
): string {
  if (!image?.isEnabled || !image.assetId) return fallback;
  return publishedImages?.find(({ assetId }) => assetId === image.assetId)?.secureUrl
    || fallback;
}

export function websiteImageError(
  event: SyntheticEvent<HTMLImageElement>,
  fallback: string,
): void {
  const image = event.currentTarget;
  if (image.dataset.fallbackApplied) return;
  image.dataset.fallbackApplied = "true";
  image.src = fallback;
}
