import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WebsiteCms from '../pages/superadmin/WebsiteCms';
import * as cmsQueries from '../queries/websiteCmsQueries';

vi.mock('../components/SuperAdminLayout', () => ({
  default: ({ children }) => <div data-testid="super-admin-layout">{children}</div>,
}));

vi.mock('../queries/websiteCmsQueries', () => ({
  fetchWebsiteDraftPreview: vi.fn(),
  usePublishWebsiteMutation: vi.fn(),
  usePublishedWebsiteQuery: vi.fn(),
  useRestoreWebsiteVersionMutation: vi.fn(),
  useSaveWebsiteDraftMutation: vi.fn(),
  useWebsiteAssetsQuery: vi.fn(),
  useDeleteWebsiteImageMutation: vi.fn(),
  useWebsiteDraftQuery: vi.fn(),
  useWebsiteVersionQuery: vi.fn(),
  useWebsiteVersionsQuery: vi.fn(),
  useUploadWebsiteImageMutation: vi.fn(),
}));

const initialContent = {
  header: {
    logo: { assetId: null, altText: 'School logo', sortOrder: 0, isEnabled: true },
    schoolName: 'Biyyaf Secondary School',
    location: 'Bale Robe',
    tagline: 'A school tagline',
    navigation: [
      { id: 'home', label: 'Home' },
      { id: 'about', label: 'About' },
      { id: 'academics', label: 'Academics' },
      { id: 'studentLife', label: 'Student Life' },
      { id: 'community', label: 'Community' },
      { id: 'contact', label: 'Contact' },
    ],
  },
  hero: {
    eyebrow: 'Knowledge and character',
    accreditationLabel: 'Accreditation label',
    heading: 'Learn and lead',
    description: 'School introduction.',
    primaryButtonLabel: 'Explore',
    secondaryButtonLabel: 'Discover',
    slides: [{
      id: 'campus',
      name: 'Campus',
      image: { assetId: null, altText: 'Campus image', sortOrder: 0, isEnabled: true },
    }, {
      id: 'classroom',
      name: 'Classroom',
      image: { assetId: null, altText: 'Classroom image', sortOrder: 1, isEnabled: true },
    }],
    principles: [
      { id: 'faith', title: 'Faith', detail: 'Ethical roots' },
      { id: 'knowledge', title: 'Knowledge', detail: 'Academic rigor' },
      { id: 'character', title: 'Character', detail: 'Leadership' },
      { id: 'civic', title: 'Civic', detail: 'Community service' },
    ],
  },
  about: {
    kicker: 'Who we are',
    heading: 'About the school',
    paragraphs: ['A school for learners.'],
    image: { assetId: null, altText: 'About image', sortOrder: 0, isEnabled: true },
    imageCaption: 'Classroom image',
    mottoLabel: 'School motto',
    motto: 'Dream, Believe, Achieve.',
    mottoDescription: 'A motto description.',
    values: [{ id: 'integrity', title: 'Integrity', description: 'Act with integrity.' }],
  },
  academics: {
    kicker: 'Curriculum',
    heading: 'Academic programs',
    introduction: 'Academic introduction.',
    lowerSecondary: {
      gradeLabel: 'Grades 9–10',
      tierLabel: 'Foundation',
      title: 'Lower secondary',
      description: 'Lower secondary description.',
      pillarsHeading: 'Core pillars',
      pillars: [
        { id: 'science', title: 'Science', detail: 'Scientific study.' },
        { id: 'math', title: 'Math', detail: 'Mathematics.' },
        { id: 'social-studies', title: 'Social studies', detail: 'History and geography.' },
        { id: 'languages', title: 'Languages', detail: 'Language and civic education.' },
      ],
      footerTitle: 'Textbooks',
      footerDescription: 'National curriculum',
      footerLabel: 'Comprehensive',
    },
    upperSecondary: {
      gradeLabel: 'Grades 11–12',
      tierLabel: 'Specialized',
      title: 'Upper secondary',
      description: 'Upper secondary description.',
      streams: [{ id: 'natural-sciences', title: 'Natural sciences', description: 'Science stream.' }],
      footerTitle: 'Examination preparation',
      footerDescription: 'University preparation',
      footerLabel: 'Senior division',
    },
  },
  studentLife: {
    kicker: 'Student life',
    heading: 'Student life and growth',
    introduction: 'Student life introduction.',
    badge: 'Student community',
    feature: {
      image: { assetId: null, altText: 'Laboratory image', sortOrder: 0, isEnabled: true },
      kicker: 'Feature kicker',
      imageCaption: 'Feature image caption.',
      title: 'Science in action',
      description: 'Practical learning.',
    },
    features: [{ id: 'clubs', title: 'Clubs', description: 'Student clubs and activities.' }],
  },
  community: {
    kicker: 'Community',
    heading: 'Community and shared commitment',
    introduction: 'Community introduction.',
    pillars: [{ id: 'students', label: 'Students', title: 'Students', description: 'Student community.', value: 'Learning' }],
  },
  directory: {
    kicker: 'School directory',
    heading: 'Official school information',
    introduction: 'Directory introduction.',
    schoolLabel: 'School',
    schoolName: 'Biyyaf Secondary School',
    accreditation: 'Accreditation details.',
    contacts: [
      { id: 'location', label: 'Location', value: 'Bale Robe', secondary: null, href: null },
      { id: 'telephone', label: 'Telephone', value: '+2519001233', secondary: null, href: 'tel:+2519001233' },
      { id: 'email', label: 'Email', value: 'info@example.org', secondary: null, href: 'mailto:info@example.org' },
      { id: 'website', label: 'Website', value: 'www.biyyafschool.com', secondary: null, href: 'https://www.biyyafschool.com' },
    ],
    portal: {
      label: 'Portal',
      title: 'Learning portal',
      description: 'Portal description.',
      status: 'Operational',
      platform: 'School platform',
    },
  },
  footer: {
    logo: { assetId: null, altText: 'School logo', sortOrder: 0, isEnabled: true },
    brandName: 'Biyyaf Secondary School',
    motto: 'Dream, Believe, Achieve.',
    description: 'Footer description.',
    accreditation: 'Accredited Institution',
    registration: 'Registration information.',
    linksHeading: 'Institutional links',
    links: [
      { id: 'about', label: 'About' },
      { id: 'academics', label: 'Academics' },
      { id: 'studentLife', label: 'Student life' },
      { id: 'community', label: 'Community' },
    ],
    contactHeading: 'Contact',
    location: 'Bale Robe',
    telephone: '+2519001233',
    email: 'info@example.org',
    hours: 'School hours.',
    copyright: 'Copyright information.',
    informationLinkLabel: 'School information',
    socialLinks: [],
  },
};

const savedDraft = {
  id: 'draft-id',
  documentId: 'document-id',
  content: initialContent,
  draftRevision: 4,
  updatedAt: '2026-10-01T10:00:00.000Z',
};

function applyContentPatch(base, patch) {
  if (Array.isArray(patch)) return structuredClone(patch);
  if (patch && typeof patch === 'object' && patch.$op === 'items' && Array.isArray(base)) {
    const result = structuredClone(base);
    for (const { id, fields } of patch.update || []) {
      const index = result.findIndex((item) => item.id === id);
      if (index >= 0) result[index] = applyContentPatch(result[index], fields);
    }
    for (const id of patch.remove || []) {
      const index = result.findIndex((item) => item.id === id);
      if (index >= 0) result.splice(index, 1);
    }
    result.push(...structuredClone(patch.append || []));
    return result;
  }
  if (!patch || typeof patch !== 'object') return patch;
  const result = structuredClone(base || {});
  for (const [key, value] of Object.entries(patch)) {
    result[key] = value && typeof value === 'object'
      ? applyContentPatch(base?.[key], value)
      : value;
  }
  return result;
}

let saveMutation;
let uploadMutation;
let deleteMutation;
let publishMutation;
let restoreMutation;
function configureQueries() {
  cmsQueries.useWebsiteDraftQuery.mockReturnValue({
    data: savedDraft,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn().mockResolvedValue({ data: savedDraft }),
  });
  cmsQueries.usePublishedWebsiteQuery.mockReturnValue({
    data: {
      published: true,
      version: { versionNumber: 3, publishedAt: '2026-09-30T10:00:00.000Z' },
      content: initialContent,
    },
    isLoading: false,
    isError: false,
  });
  cmsQueries.useWebsiteVersionsQuery.mockReturnValue({
    data: [{
      id: 'version-id',
      versionNumber: 3,
      publishedAt: '2026-09-30T10:00:00.000Z',
      publishedById: null,
    }],
    isLoading: false,
    isError: false,
    error: null,
  });
  cmsQueries.useWebsiteAssetsQuery.mockReturnValue({
    data: [{
      id: 'asset-id',
      secureUrl: 'https://images.example.test/campus.jpg',
      originalFilename: 'campus.jpg',
      defaultAltText: 'Campus building',
      mimeType: 'image/jpeg',
      format: 'jpg',
      width: 640,
      height: 480,
      fileSizeBytes: 1024,
      status: 'active',
      createdAt: '2026-10-01T10:00:00.000Z',
    }],
    isLoading: false,
    isError: false,
    error: null,
  });
  cmsQueries.useWebsiteVersionQuery.mockImplementation((id) => ({
    data: id ? {
      id: 'version-id',
      versionNumber: 3,
      publishedAt: '2026-09-30T10:00:00.000Z',
      content: initialContent,
    } : undefined,
    isLoading: false,
  }));
  cmsQueries.useSaveWebsiteDraftMutation.mockReturnValue({
    mutateAsync: saveMutation,
    isPending: false,
  });
  cmsQueries.useUploadWebsiteImageMutation.mockReturnValue({
    mutateAsync: uploadMutation,
    isPending: false,
  });
  cmsQueries.useDeleteWebsiteImageMutation.mockReturnValue({
    mutateAsync: deleteMutation,
    isPending: false,
  });
  cmsQueries.usePublishWebsiteMutation.mockReturnValue({
    mutateAsync: publishMutation,
    isPending: false,
  });
  cmsQueries.useRestoreWebsiteVersionMutation.mockReturnValue({
    mutateAsync: restoreMutation,
    isPending: false,
  });
  cmsQueries.fetchWebsiteDraftPreview.mockResolvedValue({ content: initialContent });
}

describe('Super Admin landing page CMS', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    saveMutation = vi.fn().mockResolvedValue(savedDraft);
    uploadMutation = vi.fn().mockResolvedValue({
      id: 'new-asset',
      secureUrl: 'https://images.example.test/replacement.jpg',
      defaultAltText: 'Replacement image',
    });
    deleteMutation = vi.fn().mockResolvedValue({ id: 'asset-id', status: 'deleted' });
    publishMutation = vi.fn().mockResolvedValue({});
    restoreMutation = vi.fn().mockResolvedValue({ ...savedDraft, draftRevision: 5 });
    configureQueries();
  });

  it('shows publishing and draft status on the CMS dashboard', () => {
    render(<WebsiteCms />);

    expect(screen.getByText('Landing page overview')).toBeInTheDocument();
    expect(screen.getByText('Published')).toBeInTheDocument();
    expect(screen.getAllByText('Version 3').length).toBeGreaterThan(0);
    expect(screen.getByText('Revision 4')).toBeInTheDocument();
  });

  it('keeps hero slide image controls within their column beside readable principles', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /Homepage hero/ }));

    const imageControl = screen.getAllByRole('button', { name: 'Choose or replace image' })[0];
    const slideContentGrid = imageControl.closest('fieldset')?.parentElement?.parentElement;
    expect(slideContentGrid).toHaveClass('grid-cols-1', 'min-w-0');
    expect(screen.getByText('School principles')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Faith')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Ethical roots')).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox', { name: 'Show this image' })).toHaveLength(2);
  });

  it('renders structured editors for every backend-supported content section', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));

    const sections = [
      ['Header & navigation', 'Update the school identity'],
      ['Homepage hero', 'Manage the homepage introduction'],
      ['About the school', 'Tell visitors about the school'],
      ['Academic programs', 'Describe the lower- and upper-secondary programs'],
      ['Student life', 'Share the activities and experiences'],
      ['Community', 'Describe the people and groups'],
      ['School directory', 'Keep official school contact details'],
      ['Footer', 'Edit the school information and links'],
    ];
    const sectionNav = screen.getByRole('navigation', { name: 'Website content sections' });
    for (const [section, description] of sections) {
      const sectionButton = within(sectionNav).getByRole('button', { name: new RegExp(section) });
      expect(sectionButton).toBeInTheDocument();
      await user.click(sectionButton);
      expect(screen.getByRole('heading', { name: section })).toBeInTheDocument();
      expect(screen.getByText(new RegExp(description))).toBeInTheDocument();
    }

    await user.click(within(sectionNav).getByRole('button', { name: /Academic programs/ }));
    expect(screen.getAllByRole('textbox', { name: 'Edit Description' }).length).toBeGreaterThan(1);
    await user.click(within(sectionNav).getByRole('button', { name: /School directory/ }));
    expect(screen.getAllByRole('textbox', { name: 'Edit Contact value' })).toHaveLength(4);
    await user.click(within(sectionNav).getByRole('button', { name: /Footer/ }));
    expect(screen.getByRole('textbox', { name: 'Edit Email address' })).toHaveValue('info@example.org');
  });

  it('shows the existing website defaults when the draft response is complete and nothing is published', async () => {
    const user = userEvent.setup();
    cmsQueries.useWebsiteDraftQuery.mockReturnValue({
      data: { ...savedDraft, content: initialContent },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    cmsQueries.usePublishedWebsiteQuery.mockReturnValue({
      data: { published: false, version: null, content: null },
      isLoading: false,
      isError: false,
    });
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /Homepage hero/ }));

    expect(screen.getByRole('textbox', { name: 'Edit Main heading' })).toHaveValue('Learn and lead');
    expect(screen.getByAltText('Campus image')).toHaveAttribute('src', expect.stringContaining('campus-placeholder'));
    expect(screen.queryByText(/manually populate every field/i)).not.toBeInTheDocument();
  });

  it('saves edited content with the expected draft revision', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /Homepage hero/ }));
    const heading = screen.getByRole('textbox', { name: 'Edit Main heading' });
    await user.clear(heading);
    await user.type(heading, 'A revised school heading');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(saveMutation).toHaveBeenCalledWith({
      expectedDraftRevision: 4,
      content: expect.objectContaining({
        hero: expect.objectContaining({ heading: 'A revised school heading' }),
      }),
    }));
    expect(saveMutation.mock.calls[0][0].content).not.toHaveProperty('footer');
  });

  it('reorders repeatable hero slides and keeps their image ordering in sync', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /Homepage hero/ }));
    await user.click(screen.getByRole('button', { name: 'Move Hero slides item 2 up' }));
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(saveMutation).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.objectContaining({
        hero: expect.objectContaining({
          slides: [
            expect.objectContaining({ name: 'Classroom', image: expect.objectContaining({ sortOrder: 0 }) }),
            expect.objectContaining({ name: 'Campus', image: expect.objectContaining({ sortOrder: 1 }) }),
          ],
        }),
      }),
    })));
  });

  it('edits an individual repeatable item without replacing its siblings', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /Student life/ }));
    const titles = screen.getAllByRole('textbox', { name: 'Edit Title' });
    await user.clear(titles.at(-1));
    await user.type(titles.at(-1), 'Student clubs and leadership');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      const request = saveMutation.mock.calls[0][0];
      expect(request.content.studentLife.features).toEqual({
        $op: 'items',
        update: [{
          id: 'clubs',
          fields: { title: 'Student clubs and leadership' },
        }],
        remove: [],
        append: [],
      });
    });
  });

  it('adds and removes repeatable about values with stable identifiers', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /About the school/ }));
    await user.click(screen.getByRole('button', { name: 'Add school value' }));
    expect(screen.getByText('New value')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove School values item 2' }));
    expect(screen.queryByText('New value')).not.toBeInTheDocument();
    expect(screen.getByText('Integrity')).toBeInTheDocument();
  });

  it('replaces then removes a draft image reference without affecting published content', async () => {
    const user = userEvent.setup();
    let latestDraft = savedDraft;
    cmsQueries.useWebsiteDraftQuery.mockImplementation(() => ({
      data: latestDraft,
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn().mockResolvedValue({ data: latestDraft }),
    }));
    saveMutation.mockImplementation(async ({ content, expectedDraftRevision }) => {
      latestDraft = {
        ...savedDraft,
        content: applyContentPatch(latestDraft.content, content),
        draftRevision: expectedDraftRevision + 1,
      };
      return latestDraft;
    });
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /About the school/ }));
    await user.click(screen.getByRole('button', { name: 'Choose or replace image' }));
    await user.click(screen.getByRole('button', { name: 'Select campus.jpg' }));
    await user.click(screen.getByRole('button', { name: 'Use selected image' }));
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(saveMutation).toHaveBeenNthCalledWith(1, expect.objectContaining({
      content: expect.objectContaining({
        about: expect.objectContaining({
          image: expect.objectContaining({ assetId: 'asset-id', altText: 'Campus building' }),
        }),
      }),
    })));

    await user.click(await screen.findByRole('button', { name: 'Use website default' }));
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(saveMutation).toHaveBeenNthCalledWith(2, expect.objectContaining({
      content: expect.objectContaining({
        about: expect.objectContaining({
          image: expect.objectContaining({ assetId: null }),
        }),
      }),
    })));
    expect(cmsQueries.usePublishedWebsiteQuery().data.content).toEqual(initialContent);
  });

  it('uploads and previews an image replacement before saving the draft', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /About the school/ }));
    await user.click(screen.getByRole('button', { name: 'Choose or replace image' }));
    await user.click(screen.getByRole('tab', { name: 'Upload from Computer' }));
    const file = new File(['image'], 'new-classroom.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Choose image from computer'), file);
    await user.click(screen.getByRole('button', { name: 'Upload and use image' }));

    await waitFor(() => expect(uploadMutation).toHaveBeenCalledWith({
      file,
      altText: 'About image',
    }));
    expect(await screen.findByAltText('About image')).toHaveAttribute(
      'src',
      'https://images.example.test/replacement.jpg',
    );
    expect(saveMutation).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  it('reuses an existing media asset for the header logo without uploading a duplicate', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /Header & navigation/ }));
    await user.click(screen.getByRole('button', { name: 'Choose or replace image' }));
    await user.click(screen.getByRole('button', { name: 'Select campus.jpg' }));
    expect(await screen.findByText(/^Uploaded /)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Use selected image' }));
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(saveMutation).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.objectContaining({
        header: expect.objectContaining({ logo: expect.objectContaining({ assetId: 'asset-id' }) }),
      }),
    })));
    expect(uploadMutation).not.toHaveBeenCalled();
  });

  it('uses the published snapshot as a starting point when an uninitialized draft is empty', async () => {
    const user = userEvent.setup();
    cmsQueries.useWebsiteDraftQuery.mockReturnValue({
      data: { ...savedDraft, content: {} },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));

    expect(await screen.findByText(/published website is being used as the starting point/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Homepage hero/ }));
    const heading = screen.getByRole('textbox', { name: 'Edit Main heading' });
    expect(heading).toHaveValue('Learn and lead');
    await user.clear(heading);
    await user.type(heading, 'Starting draft from published content');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(saveMutation).toHaveBeenCalledWith(expect.objectContaining({
      expectedDraftRevision: 4,
      content: expect.objectContaining({
        hero: expect.objectContaining({ heading: 'Starting draft from published content' }),
      }),
    })));
  });

  it('keeps unsaved text visible when the server reports a revision conflict', async () => {
    const user = userEvent.setup();
    saveMutation.mockRejectedValueOnce({ response: { status: 409 } });
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /Homepage hero/ }));
    const heading = screen.getByRole('textbox', { name: 'Edit Main heading' });
    await user.clear(heading);
    await user.type(heading, 'My unsaved version');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByText(/This draft changed on the server/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Edit Main heading' })).toHaveValue('My unsaved version');
    await user.click(screen.getByRole('button', { name: 'Reload latest draft' }));
    expect(screen.getByRole('textbox', { name: 'Edit Main heading' })).toHaveValue('Learn and lead');
  });

  it('uploads CMS media with the supplied alt text', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(within(screen.getByRole('navigation', { name: 'Landing page CMS' })).getByRole('button', { name: 'Media library' }));
    await user.type(screen.getByLabelText('Default alt text'), 'School courtyard');
    const file = new File(['image'], 'courtyard.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Image file'), file);
    await user.click(screen.getByRole('button', { name: 'Upload to media library' }));

    await waitFor(() => expect(uploadMutation).toHaveBeenCalledWith({
      file,
      altText: 'School courtyard',
    }));
  });

  it('requires a selected placement before using a library image', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(within(screen.getByRole('navigation', { name: 'Landing page CMS' })).getByRole('button', { name: 'Media library' }));
    const useButton = screen.getByRole('button', { name: 'Use for selected placement' });
    expect(useButton).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Image placement'), 'hero.slides.0.image');
    expect(useButton).toBeEnabled();
    await user.click(useButton);
    await user.click(within(screen.getByRole('navigation', { name: 'Landing page CMS' })).getByRole('button', { name: 'Content editor' }));
    await user.click(screen.getByRole('button', { name: /Homepage hero/ }));
    expect(screen.getByAltText('Campus building')).toHaveAttribute('src', 'https://images.example.test/campus.jpg');
  });

  it('requires confirmation before deleting an unused media image and reports success', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(within(screen.getByRole('navigation', { name: 'Landing page CMS' })).getByRole('button', { name: 'Media library' }));
    await user.click(screen.getByRole('button', { name: 'Delete image' }));
    expect(screen.getByRole('dialog', { name: 'Delete this image?' })).toHaveTextContent(
      'This action cannot be undone.',
    );
    expect(deleteMutation).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Delete this image?' })).not.toBeInTheDocument();
    expect(deleteMutation).not.toHaveBeenCalled();
    expect(screen.getByAltText('Campus building')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete image' }));
    await user.click(screen.getByRole('button', { name: 'Delete Image' }));
    await waitFor(() => expect(deleteMutation).toHaveBeenCalledWith('asset-id'));
    expect(await screen.findByRole('status')).toHaveTextContent('was deleted from the Media Library.');
  });

  it('prevents deleting an image selected in the current editor content', async () => {
    const user = userEvent.setup();
    const draftWithImage = structuredClone(savedDraft);
    draftWithImage.content.about.image.assetId = 'asset-id';
    cmsQueries.useWebsiteDraftQuery.mockReturnValue({
      data: draftWithImage,
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<WebsiteCms />);
    await user.click(within(screen.getByRole('navigation', { name: 'Landing page CMS' })).getByRole('button', { name: 'Media library' }));
    await user.click(screen.getByRole('button', { name: 'Delete image' }));

    expect(screen.getByText(/currently selected in the editor/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Image' })).toBeDisabled();
    expect(deleteMutation).not.toHaveBeenCalled();
  });

  it('shows protected preview content and requires confirmation before publishing', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(screen.getByRole('button', { name: 'Preview', exact: true }));
    expect(await screen.findByRole('dialog', { name: /Review website content/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close preview' }));
    await user.click(screen.getByRole('button', { name: 'Publish changes' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Publish this draft?');
    expect(publishMutation).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm publish' }));
    await waitFor(() => expect(publishMutation).toHaveBeenCalledWith({
      expectedDraftRevision: 4,
      expectedPublishedVersionNumber: 3,
    }));
  });

  it('inspects a published version and offers restoration as a separate draft action', async () => {
    const user = userEvent.setup();
    render(<WebsiteCms />);
    await user.click(within(screen.getByRole('navigation', { name: 'Landing page CMS' })).getByRole('button', { name: 'Version history' }));
    await user.click(screen.getByRole('button', { name: /Version 3/ }));
    expect(await screen.findByText('Published snapshots')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore as draft' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore as draft' }));
    expect(await screen.findByText(/Restore version 3/)).toBeInTheDocument();
    expect(restoreMutation).not.toHaveBeenCalled();
    await user.click(screen.getAllByRole('button', { name: 'Restore as draft', exact: true }).at(-1));
    await waitFor(() => expect(restoreMutation).toHaveBeenCalledWith({
      versionId: 'version-id',
      expectedDraftRevision: 4,
    }));
  });
});
