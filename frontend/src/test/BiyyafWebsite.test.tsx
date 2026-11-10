import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "../api/axios";
import { websiteImages } from "../components/public/websiteImages";
import BiyyafWebsite from "../pages/public/BiyyafWebsite";
import type { PublishedWebsite } from "../queries/websiteCmsQueries";

vi.mock("../api/axios", () => ({
  default: {
    get: vi.fn(),
  },
}));

const published = (
  content: NonNullable<PublishedWebsite["content"]>,
  images: NonNullable<PublishedWebsite["images"]> = [],
): PublishedWebsite => ({
  published: true,
  version: { versionNumber: 1, publishedAt: "2026-11-09T10:00:00.000Z" },
  content,
  images,
});

function renderWebsite() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <BiyyafWebsite />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Biyyaf public website CMS integration", () => {
  const getRequest = vi.mocked(api.get);

  beforeEach(() => {
    getRequest.mockReset();
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((media: string) => ({
        matches: false,
        media,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders the existing website defaults when no version has been published", async () => {
    getRequest.mockResolvedValue({
      data: { published: false, version: null, content: null },
    } as never);

    renderWebsite();

    expect(screen.getByRole("heading", { name: "Learning Today. Leading Tomorrow." })).toBeInTheDocument();
    expect(screen.getByText("Biyyaf Secondary School", { selector: ".biyyaf-brand__name" })).toBeInTheDocument();
    expect(getRequest).toHaveBeenCalledWith("/website/public");
    await waitFor(() => expect(getRequest.mock.calls.map(([url]) => url)).toEqual(["/website/public"]));
    expect(screen.getByRole("link", { name: "Login" })).toHaveAttribute("href", "/login");
    const menuButton = document.querySelector(".biyyaf-menu-toggle");
    expect(menuButton).not.toBeNull();
    fireEvent.click(menuButton as HTMLButtonElement);
    expect(document.querySelector(".biyyaf-mobile-nav")).toBeInTheDocument();
  });

  it("uses published content and images while retaining defaults for blank fields", async () => {
    getRequest.mockResolvedValue({
      data: published(
        {
          header: {
            schoolName: "Biyyaf Learning Centre",
            navigation: [{ id: "about", label: "Our School" }],
            logo: { assetId: "header-logo", altText: "Header crest", isEnabled: true },
          },
          hero: {
            heading: "A published hero heading",
            description: null,
            slides: [{
              id: "campus",
              name: "Main Campus",
              image: { assetId: "hero-asset", altText: "Published campus photo", isEnabled: true },
            }],
          },
          about: { heading: "" },
          directory: {
            contacts: [
              {
                id: "telephone",
                label: "Published telephone",
                value: "+251 911 000 111",
                secondary: "Registrar",
                href: "tel:+251911000111",
              },
            ],
          },
          footer: {
            brandName: "Biyyaf Learning Centre",
            logo: { assetId: "footer-logo", altText: "Footer crest", isEnabled: true },
          },
        },
        [
          { assetId: "header-logo", secureUrl: "https://cdn.example.test/header.png" },
          { assetId: "footer-logo", secureUrl: "https://cdn.example.test/footer.png" },
          { assetId: "hero-asset", secureUrl: "https://cdn.example.test/hero.jpg" },
        ],
      ),
    } as never);

    renderWebsite();

    expect(await screen.findByRole("heading", { name: "A published hero heading" })).toBeInTheDocument();
    expect(screen.getByText("Biyyaf Learning Centre", { selector: ".biyyaf-brand__name" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Our School" })).toHaveAttribute("href", "#about");
    expect(screen.getByRole("heading", { name: "An Institution of Purpose & Character" })).toBeInTheDocument();
    expect(screen.getByText(/A place where learning, character/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "+251 911 000 111" })).toHaveAttribute(
      "href",
      "tel:+251911000111",
    );
    expect(screen.getByAltText("Header crest")).toHaveAttribute(
      "src",
      "https://cdn.example.test/header.png",
    );
    expect(screen.getByAltText("Footer crest")).toHaveAttribute(
      "src",
      "https://cdn.example.test/footer.png",
    );
    const heroImage = await screen.findByAltText("Published campus photo");
    expect(heroImage).toHaveAttribute("src", "https://cdn.example.test/hero.jpg");
    expect(heroImage).toHaveClass("biyyaf-hero__image--active");
  });

  it("replaces only the About image and falls back if its published URL fails", async () => {
    getRequest.mockResolvedValue({
      data: published(
        {
          about: {
            image: { assetId: "about-asset", altText: "Published classroom photo", isEnabled: true },
          },
        },
        [{ assetId: "about-asset", secureUrl: "https://cdn.example.test/about.jpg" }],
      ),
    } as never);

    const { container } = renderWebsite();

    const aboutImage = await screen.findByAltText("Published classroom photo");
    expect(aboutImage).toHaveAttribute("src", "https://cdn.example.test/about.jpg");
    expect(container.querySelector(".biyyaf-hero__image--active")).toHaveAttribute(
      "src",
      websiteImages.campus,
    );
    fireEvent.error(aboutImage);
    expect(aboutImage.getAttribute("src")).toContain("classroom-placeholder");
  });

  it("renders CMS repeatable item order and intentional additions and removals", async () => {
    getRequest.mockResolvedValue({
      data: published({
        about: {
          values: [
            { id: "empirical-inquiry", title: "Inquiry first", description: "First description" },
            { id: "new-value", title: "New school value", description: "New description" },
          ],
        },
        community: {
          pillars: [
            { id: "teachers", label: "Second", title: "Teachers updated", description: "Teacher details", value: "Teacher value" },
            { id: "students", label: "First", title: "Students updated", description: "Student details", value: "Student value" },
          ],
        },
        academics: {
          kicker: "Published curriculum",
          lowerSecondary: {
            title: "Updated lower school",
            pillars: [
              { id: "core-sciences", title: "Updated science", detail: "New science detail" },
            ],
          },
          upperSecondary: {
            streams: [
              { id: "natural-sciences", title: "Updated stream", description: "New stream detail" },
            ],
          },
        },
        studentLife: {
          badge: "Student badge",
          feature: { title: "Updated student feature" },
          features: [
            { id: "classroom-laboratory", title: "Updated student card", description: "Card detail" },
          ],
        },
        footer: {
          contactHeading: "Published contacts",
          telephone: "+251 911 222 333",
          email: "hello@biyyafschool.com",
          hours: "Weekdays by appointment",
          socialLinks: [
            { id: "facebook", label: "School Facebook", href: "https://facebook.com/biyyaf" },
          ],
        },
      }),
    } as never);

    renderWebsite();

    expect(await screen.findByText("Published curriculum")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Updated lower school" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Updated stream" })).toBeInTheDocument();
    expect(screen.getByText("Student badge")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Updated student feature" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Updated student card" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Published contacts" })).toBeInTheDocument();
    expect(
      document.querySelector('.biyyaf-footer__contact a[href="tel:+251911222333"]'),
    ).toHaveTextContent("+251 911 222 333");
    expect(screen.getByRole("link", { name: "hello@biyyafschool.com" })).toHaveAttribute(
      "href",
      "mailto:hello@biyyafschool.com",
    );
    expect(screen.getByRole("link", { name: "School Facebook" })).toHaveAttribute(
      "href",
      "https://facebook.com/biyyaf",
    );
    const valueCards = document.querySelectorAll(".biyyaf-value-card");
    expect(valueCards).toHaveLength(2);
    expect(within(valueCards[0] as HTMLElement).getByRole("heading", { name: "Inquiry first" })).toBeInTheDocument();
    expect(within(valueCards[1] as HTMLElement).getByRole("heading", { name: "New school value" })).toBeInTheDocument();
    const communityCards = document.querySelectorAll(".biyyaf-community-card");
    expect(communityCards).toHaveLength(2);
    expect(within(communityCards[0] as HTMLElement).getByRole("heading", { name: "Teachers updated" })).toBeInTheDocument();
    expect(within(communityCards[1] as HTMLElement).getByRole("heading", { name: "Students updated" })).toBeInTheDocument();
  });

  it("keeps the existing page visible when the public request fails", async () => {
    getRequest.mockRejectedValue(new Error("network unavailable"));

    renderWebsite();

    expect(screen.getByRole("heading", { name: "Learning Today. Leading Tomorrow." })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Official School Information" })).toBeInTheDocument();
    expect(getRequest).toHaveBeenCalledWith("/website/public");
  });

});
