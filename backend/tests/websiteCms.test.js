let mockTransactionQueue = Promise.resolve();

jest.mock('../utils/websiteImageStorage', () => ({
  uploadWebsiteImage: jest.fn(),
  deleteWebsiteImage: jest.fn(),
}));

jest.mock('../prisma', () => ({
  $connect: jest.fn().mockResolvedValue(undefined),
  $disconnect: jest.fn().mockResolvedValue(undefined),
  $transaction: jest.fn((callback) => {
    const transaction = mockTransactionQueue.then(() => callback(require('../prisma')));
    mockTransactionQueue = transaction.catch(() => undefined);
    return transaction;
  }),
  $queryRaw: jest.fn().mockResolvedValue([]),
  academicYear: {
    findFirst: jest.fn().mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000004',
      isActive: true,
      branchId: null,
    }),
  },
  websiteDocument: {
    findUnique: jest.fn(),
    upsert: jest.fn(),
    update: jest.fn(),
  },
  websiteDraftWorkspace: {
    upsert: jest.fn(),
    updateMany: jest.fn(),
    findUnique: jest.fn(),
  },
  websiteAsset: {
    create: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
  websiteContentImageReference: {
    deleteMany: jest.fn(),
    createMany: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
  },
  websiteAuditLog: {
    create: jest.fn(),
  },
  websitePublishOutbox: {
    create: jest.fn(),
  },
  websiteVersion: {
    findMany: jest.fn(),
    create: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    deleteMany: jest.fn(),
  },
}));

const jwt = require('jsonwebtoken');
const request = require('supertest');
const prisma = require('../prisma');
const websiteImageStorage = require('../utils/websiteImageStorage');
const websiteService = require('../services/websiteService');
const app = require('../server');
let mockPublishedVersionNumber = 0;
let mockCurrentPublishedVersion = null;
let mockHistoricalVersion = null;

const createToken = (role) => jwt.sign(
  { _id: '00000000-0000-4000-8000-000000000001', role },
  process.env.JWT_SECRET || 'fallback_secret_key',
);

const validContent = {
  header: {
    logo: {
      assetId: null,
      altText: 'Biyyaf Secondary School Logo',
      sortOrder: 0,
      isEnabled: true,
    },
    schoolName: 'Biyyaf Secondary School',
    location: 'Bale Robe, Oromia',
    tagline: 'Est. Academic Excellence',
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
    eyebrow: 'Knowledge • Character • Excellence — Bale Robe, Oromia',
    accreditationLabel: 'MoE Accredited',
    heading: 'Learning Today. Leading Tomorrow.',
    description: 'A place for learning and discovery.',
    primaryButtonLabel: 'Explore Our School',
    secondaryButtonLabel: 'Discover Student Life',
    slides: ['Campus', 'Classroom', 'Laboratory'].map((name, sortOrder) => ({
      id: name.toLowerCase(),
      name,
      image: {
        assetId: null,
        altText: `Illustrative ${name.toLowerCase()} placeholder`,
        sortOrder,
        isEnabled: true,
      },
    })),
    principles: [
      { id: 'faith', title: 'Faith & Moral Values', detail: 'Ethical Roots' },
      { id: 'knowledge', title: 'Knowledge & Rigor', detail: 'Grades 9 – 12' },
      { id: 'character', title: 'Character & Leadership', detail: 'Empowerment' },
      { id: 'civic', title: 'Civic Service', detail: 'Community First' },
    ],
  },
  about: {
    kicker: 'Who We Are & Our Mandate',
    heading: 'An Institution of Purpose & Character',
    paragraphs: ['Biyyaf Secondary School serves its community.'],
    image: {
      assetId: null,
      altText: 'Illustrative classroom placeholder',
      sortOrder: 0,
      isEnabled: true,
    },
    imageCaption: 'Illustrative classroom placeholder.',
    mottoLabel: 'Institutional Motto',
    motto: 'Dream, Believe, Achieve.',
    mottoDescription: 'Students work diligently with integrity.',
    values: [
      { id: 'ethical-citizenship', title: 'Ethical Citizenship', description: 'Integrity and civic responsibility.' },
      { id: 'empirical-inquiry', title: 'Empirical Inquiry', description: 'Knowledge grounded in observation.' },
    ],
  },
  academics: {
    kicker: 'Standard-Aligned Curriculum',
    heading: 'Our Academic Programs',
    introduction: 'We support students through secondary education.',
    lowerSecondary: {
      gradeLabel: 'Grades 9 – 10',
      tierLabel: 'Foundation Tier',
      title: 'Lower Secondary Education',
      description: 'Learners consolidate core academic principles.',
      pillarsHeading: 'Curricular Core Pillars:',
      pillars: [
        { id: 'core-sciences', title: 'Core Sciences:', detail: 'Biology, Chemistry, and Physics.' },
        { id: 'mathematics', title: 'Mathematics:', detail: 'Algebra, geometry, and statistics.' },
        { id: 'social-studies', title: 'Social Studies:', detail: 'History, geography, and environment.' },
        { id: 'languages-civic-ethics', title: 'Languages & Civic Ethics:', detail: 'Languages and democratic citizenry.' },
      ],
      footerTitle: 'Standard Textbooks',
      footerDescription: 'Aligned with National Curriculum',
      footerLabel: 'Comprehensive',
    },
    upperSecondary: {
      gradeLabel: 'Grades 11 – 12',
      tierLabel: 'Specialized Streams',
      title: 'Upper Secondary Education',
      description: 'Upper secondary prepares scholars for further study.',
      streams: [
        { id: 'natural-sciences', title: 'Stream A: Natural Sciences', description: 'Sciences and mathematics.' },
        { id: 'social-sciences', title: 'Stream B: Social Sciences', description: 'Economics, history, and humanities.' },
      ],
      footerTitle: 'ESSLCE Preparation',
      footerDescription: 'University Entrance Focus',
      footerLabel: 'Senior Division',
    },
  },
  studentLife: {
    kicker: 'Life on Campus',
    heading: 'Student Life & Holistic Development',
    introduction: 'A formative place for friendship and discovery.',
    badge: 'Thriving Student Body',
    feature: {
      image: {
        assetId: null,
        altText: 'Illustrative laboratory placeholder',
        sortOrder: 0,
        isEnabled: true,
      },
      kicker: 'Empirical Rigor',
      imageCaption: 'Illustrative placeholder.',
      title: 'Science in Action',
      description: 'Practical experiments foster scientific inquiry.',
    },
    features: [
      { id: 'classroom-laboratory', title: 'Classroom & Laboratory Experiences', description: 'Guided theory and practical learning.' },
      { id: 'collaboration-creativity', title: 'Student Collaboration & Creativity', description: 'Study groups, debate, and writing.' },
      { id: 'sports-cultural-heritage', title: 'Sports, Recreation & Cultural Heritage', description: 'Athletics and cultural celebrations.' },
      { id: 'ethical-civic-participation', title: 'Ethical & Civic Participation', description: 'Responsibility and community outreach.' },
    ],
  },
  community: {
    kicker: 'Our Unified Fabric',
    heading: 'Community & Shared Commitment',
    introduction: 'Excellence grows through shared investment.',
    pillars: [
      { id: 'students', label: 'The Heart', title: 'Students', description: 'Scholars discover and support one another.', value: 'Daily Academic Ownership' },
      { id: 'teachers', label: 'The Mentors', title: 'Teachers', description: 'Educators provide subject mastery and care.', value: 'Subject Matter Mastery' },
      { id: 'parents-guardians', label: 'The Foundation', title: 'Parents & Guardians', description: 'Families collaborate with faculty.', value: 'Continuous Home Support' },
      { id: 'bale-robe-community', label: 'The Roots', title: 'Bale Robe Community', description: 'Community supports school vitality.', value: 'Civic Strength & Heritage' },
    ],
  },
  directory: {
    kicker: 'Administrative Directory',
    heading: 'Official School Information',
    introduction: 'Institutional details and contacts.',
    schoolLabel: 'Secondary Academic Registry',
    schoolName: 'Biyyaf Secondary School',
    accreditation: 'Accreditation details require verification.',
    contacts: [
      { id: 'location', label: 'Campus Location', value: 'Bale Robe, Oromia', secondary: null, href: null },
      { id: 'telephone', label: 'Official Telephone', value: '+251 900 1233', secondary: 'Registrar Desk', href: 'tel:+2519001233' },
      { id: 'email', label: 'Electronic Mail', value: 'info@example.org', secondary: null, href: 'mailto:info@example.org' },
      { id: 'website', label: 'Web Domain', value: 'www.example.org', secondary: null, href: 'https://www.example.org' },
    ],
    portal: {
      label: 'Direct Access',
      title: 'Student & Faculty Learning Portal',
      description: 'Access learning modules and schedules.',
      status: 'System Operational',
      platform: 'Kellem LMS Platform',
    },
  },
  footer: {
    logo: {
      assetId: null,
      altText: 'Biyyaf Secondary School Crest',
      sortOrder: 0,
      isEnabled: true,
    },
    brandName: 'Biyyaf Secondary School',
    motto: 'Dream, Believe, Achieve.',
    description: 'Nurturing intellect and academic rigor.',
    accreditation: 'Accredited Institution',
    registration: 'Registration details require verification.',
    linksHeading: 'Institutional Links',
    links: [
      { id: 'about', label: 'About the Academy' },
      { id: 'academics', label: 'Curriculum & Faculty' },
      { id: 'studentLife', label: 'Student Life & Leadership' },
      { id: 'community', label: 'Alumni & Community' },
    ],
    contactHeading: 'Campus & Contact',
    location: 'Bale Robe, Oromia Region, Ethiopia',
    telephone: '+251 22 665 2410',
    email: 'registrar@example.org',
    hours: 'Monday – Friday: 8:00 AM – 5:00 PM EAT',
    copyright: '© 2025 Biyyaf Secondary School. All rights reserved.',
    informationLinkLabel: 'School Information',
    socialLinks: [],
  },
};

describe('Biyyaf website CMS read endpoints', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTransactionQueue = Promise.resolve();
    mockPublishedVersionNumber = 0;
    mockCurrentPublishedVersion = null;
    mockHistoricalVersion = null;
    prisma.academicYear.findFirst.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000004',
      isActive: true,
      branchId: null,
    });
    prisma.websiteDocument.findUnique.mockImplementation(({ where }) => {
      if (where.slug) {
        return Promise.resolve({
          currentPublishedVersion: mockCurrentPublishedVersion,
        });
      }
      return Promise.resolve({
        id: '00000000-0000-4000-8000-000000000002',
        publishedVersionNumber: mockPublishedVersionNumber,
      });
    });
    prisma.websiteDocument.upsert.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000002',
    });
    prisma.websiteDraftWorkspace.upsert.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000003',
      documentId: '00000000-0000-4000-8000-000000000002',
      content: {},
      draftRevision: 0,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    prisma.websiteDraftWorkspace.updateMany.mockResolvedValue({ count: 1 });
    prisma.websiteDraftWorkspace.findUnique.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000003',
      documentId: '00000000-0000-4000-8000-000000000002',
      content: validContent,
      draftRevision: 1,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    prisma.websiteDocument.update.mockImplementation(async ({ data }) => {
      mockPublishedVersionNumber = data.publishedVersionNumber;
      return data;
    });
    prisma.websiteAsset.findMany.mockResolvedValue([]);
    prisma.websiteAsset.findUnique.mockResolvedValue(null);
    prisma.websiteAsset.update.mockResolvedValue({});
    prisma.websiteAsset.delete.mockResolvedValue({});
    prisma.websiteContentImageReference.deleteMany.mockResolvedValue({ count: 0 });
    prisma.websiteContentImageReference.createMany.mockResolvedValue({ count: 0 });
    prisma.websiteContentImageReference.findMany.mockResolvedValue([]);
    prisma.websiteContentImageReference.count.mockResolvedValue(0);
    prisma.websiteAuditLog.create.mockResolvedValue({ id: 'audit-id' });
    prisma.websitePublishOutbox.create.mockResolvedValue({ id: 'outbox-id' });
    prisma.websiteVersion.findMany.mockResolvedValue([]);
    prisma.websiteVersion.create.mockImplementation(async ({ data }) => {
      const version = {
        id: `00000000-0000-4000-8000-${String(data.versionNumber).padStart(12, '0')}`,
        versionNumber: data.versionNumber,
        publishedAt: new Date('2026-01-01T00:00:00.000Z'),
        publishedById: data.publishedById,
        content: data.content,
      };
      mockCurrentPublishedVersion = version;
      return version;
    });
    prisma.websiteVersion.findFirst.mockImplementation(async ({ where }) => (
      mockHistoricalVersion?.id === where.id ? mockHistoricalVersion : null
    ));
    websiteImageStorage.uploadWebsiteImage.mockResolvedValue({
      public_id: 'biyyaf-website/asset-test',
      secure_url: 'https://res.cloudinary.com/example/image/upload/asset-test.jpg',
      width: 640,
      height: 480,
      bytes: 1024,
    });
    websiteImageStorage.deleteWebsiteImage.mockResolvedValue({ result: 'ok' });
    prisma.websiteAsset.create.mockImplementation(async ({ data }) => ({
      ...data,
      id: '00000000-0000-4000-8000-000000000099',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    }));
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('allows unauthenticated public access and returns published content only', async () => {
    prisma.websiteDocument.findUnique.mockResolvedValue({
      currentPublishedVersion: {
        versionNumber: 1,
        publishedAt: new Date('2026-01-01T00:00:00.000Z'),
        content: validContent,
      },
      draftWorkspace: { content: { hero: { heading: 'Draft' } } },
    });

    const response = await request(app).get('/api/website/public');

    expect(response.status).toBe(200);
    expect(response.body.content.hero.heading).toBe(validContent.hero.heading);
    expect(response.body).not.toHaveProperty('draft');
    expect(prisma.websiteDocument.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          currentPublishedVersion: expect.any(Object),
        }),
      }),
    );
  });

  it('resolves sparse published overrides over defaults without exposing drafts', async () => {
    prisma.websiteDocument.findUnique.mockResolvedValue({
      currentPublishedVersion: {
        versionNumber: 1,
        publishedAt: new Date('2026-01-01T00:00:00.000Z'),
        content: {
          hero: { heading: 'Published heading' },
          footer: { email: 'published@example.org' },
        },
        imageReferences: [],
      },
      draftWorkspace: { content: { hero: { heading: 'Unpublished heading' } } },
    });

    const response = await request(app).get('/api/website/public');

    expect(response.status).toBe(200);
    expect(response.body.content.hero.heading).toBe('Published heading');
    expect(response.body.content.hero.description).toBe(websiteService.resolveWebsiteContent({}).hero.description);
    expect(response.body.content.footer.email).toBe('published@example.org');
    expect(response.body.content.footer.telephone).toBe(websiteService.resolveWebsiteContent({}).footer.telephone);
    expect(response.body.content).not.toHaveProperty('draftWorkspace');
  });

  it('exposes URLs only for images referenced by the currently published version', async () => {
    const assetId = '00000000-0000-4000-8000-000000000005';
    const content = {
      ...validContent,
      hero: {
        ...validContent.hero,
        slides: validContent.hero.slides.map((slide, index) => (
          index === 0
            ? {
              ...slide,
              image: { ...slide.image, assetId },
            }
            : slide
        )),
      },
    };
    prisma.websiteDocument.findUnique.mockResolvedValue({
      currentPublishedVersion: {
        versionNumber: 2,
        publishedAt: new Date('2026-01-01T00:00:00.000Z'),
        content,
        imageReferences: [
          {
            assetId,
            sectionId: 'hero',
            fieldPath: 'slides.0.image',
            sortOrder: 0,
            isEnabled: true,
            altText: 'Illustrative campus placeholder',
            asset: { secureUrl: 'https://res.cloudinary.com/example/image/upload/campus.jpg' },
          },
        ],
      },
      draftWorkspace: { content: { hero: { heading: 'Draft' } } },
    });

    const response = await request(app).get('/api/website/public');

    expect(response.status).toBe(200);
    expect(response.body.images).toEqual([{
      assetId,
      secureUrl: 'https://res.cloudinary.com/example/image/upload/campus.jpg',
    }]);
  });

  it.each(['/api/admin/website/draft', '/api/admin/website/versions'])(
    'rejects unauthenticated access to %s',
    async (endpoint) => {
      const response = await request(app).get(endpoint);
      expect(response.status).toBe(401);
    },
  );

  it('rejects malformed bearer tokens with the authentication error response', async () => {
    const response = await request(app)
      .get('/api/admin/website/draft')
      .set('Authorization', 'Bearer invalid.test.token');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ message: 'Invalid or Expired Token' });
  });

  it.each(['/api/admin/website/draft', '/api/admin/website/versions'])(
    'rejects non-SuperAdmin access to %s',
    async (endpoint) => {
      const response = await request(app)
        .get(endpoint)
        .set('Authorization', `Bearer ${createToken('Teacher')}`);
      expect(response.status).toBe(403);
    },
  );

  it('returns an explicit empty published state when no published version exists', async () => {
    const response = await request(app).get('/api/website/public');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      published: false,
      version: null,
      content: null,
    });
  });

  it('initializes the CMS draft idempotently for a SuperAdmin read', async () => {
    const response = await request(app)
      .get('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`);

    expect(response.status).toBe(200);
    expect(response.body.draftRevision).toBe(0);
    expect(prisma.websiteDocument.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { slug: 'biyyaf-landing-page' },
        update: {},
      }),
    );
    expect(prisma.websiteDraftWorkspace.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { documentId: '00000000-0000-4000-8000-000000000002' },
        update: {},
      }),
    );
  });

  it('rejects invalid versions query parameters', async () => {
    const response = await request(app)
      .get('/api/admin/website/versions?limit=0')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`);

    expect(response.status).toBe(400);
    expect(prisma.websiteVersion.findMany).not.toHaveBeenCalled();
  });

  it('saves a complete draft with an atomic revision increment and audit entry', async () => {
    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 0, content: validContent });

    expect(response.status).toBe(200);
    expect(response.body.draftRevision).toBe(1);
    expect(prisma.websiteDraftWorkspace.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: '00000000-0000-4000-8000-000000000003',
          draftRevision: 0,
        },
        data: expect.objectContaining({
          content: validContent,
          draftRevision: { increment: 1 },
        }),
      }),
    );
    expect(prisma.websiteContentImageReference.deleteMany).toHaveBeenCalledWith({
      where: { draftWorkspaceId: '00000000-0000-4000-8000-000000000003' },
    });
    expect(prisma.websiteAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'draft_saved',
          outcome: 'success',
          metadata: { draftRevision: 1 },
        }),
      }),
    );
    expect(prisma.websiteVersion.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { timeout: 30000 },
    );
  });

  it('rejects the save transaction when an operation after draft update fails', async () => {
    prisma.websiteAuditLog.create.mockRejectedValueOnce(new Error('audit write failed'));

    await expect(websiteService.saveWebsiteDraft({
      expectedDraftRevision: 0,
      content: validContent,
      actorId: '00000000-0000-4000-8000-000000000001',
    })).rejects.toThrow('audit write failed');

    expect(prisma.websiteDraftWorkspace.updateMany).toHaveBeenCalled();
    expect(prisma.websiteContentImageReference.deleteMany).toHaveBeenCalled();
    expect(prisma.websiteAuditLog.create).toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { timeout: 30000 },
    );
  });

  it('stores sparse text and footer overrides without freezing other defaults', async () => {
    const patch = {
      hero: { heading: 'A new school heading' },
      footer: { email: 'contact@biyyaf.example' },
    };

    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 0, content: patch });

    expect(response.status).toBe(200);
    expect(prisma.websiteDraftWorkspace.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ content: patch }) }),
    );
    expect(websiteService.resolveWebsiteContent(patch)).toMatchObject({
      hero: {
        heading: 'A new school heading',
        description: websiteService.resolveWebsiteContent({}).hero.description,
      },
      footer: {
        email: 'contact@biyyaf.example',
        telephone: websiteService.resolveWebsiteContent({}).footer.telephone,
      },
    });
  });

  it('merges partial nested objects and preserves existing overrides', async () => {
    const existing = { hero: { heading: 'Previously saved heading' } };
    prisma.websiteDraftWorkspace.upsert.mockResolvedValueOnce({
      id: '00000000-0000-4000-8000-000000000003',
      content: existing,
    });

    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({
        expectedDraftRevision: 0,
        content: { hero: { description: 'Updated description' } },
      });

    expect(response.status).toBe(200);
    expect(prisma.websiteDraftWorkspace.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          content: {
            hero: {
              heading: 'Previously saved heading',
              description: 'Updated description',
            },
          },
          draftRevision: { increment: 1 },
          updatedById: '00000000-0000-4000-8000-000000000001',
        },
      }),
    );
  });

  it('ignores empty and null scalar values so defaults are not blanked', async () => {
    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({
        expectedDraftRevision: 0,
        content: { hero: { heading: '', description: null } },
      });

    expect(response.status).toBe(200);
    expect(prisma.websiteDraftWorkspace.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { content: {}, draftRevision: { increment: 1 }, updatedById: '00000000-0000-4000-8000-000000000001' },
      }),
    );
  });

  it('replaces repeatable arrays as complete collections and supports removals', async () => {
    const features = [validContent.studentLife.features[1]];
    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({
        expectedDraftRevision: 0,
        content: { studentLife: { features } },
      });

    expect(response.status).toBe(200);
    expect(prisma.websiteDraftWorkspace.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          content: { studentLife: { features } },
        }),
      }),
    );
    expect(websiteService.resolveWebsiteContent({ studentLife: { features } }).studentLife.features)
      .toEqual(features);
  });

  it('updates and removes repeatable items by stable id without reordering others', async () => {
    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({
        expectedDraftRevision: 0,
        content: {
          studentLife: {
            features: {
              $op: 'items',
              update: [{
                id: 'collaboration-creativity',
                fields: { description: 'Updated collaboration content.' },
              }],
              remove: ['sports-cultural-heritage'],
            },
          },
        },
      });

    expect(response.status).toBe(200);
    const savedFeatures = prisma.websiteDraftWorkspace.updateMany.mock.calls[0][0].data.content
      .studentLife.features;
    expect(savedFeatures.map((feature) => feature.id)).toEqual([
      'classroom-laboratory',
      'collaboration-creativity',
      'ethical-civic-participation',
    ]);
    expect(savedFeatures[1].description).toBe('Updated collaboration content.');
  });

  it('rejects targeted repeatable updates for unknown item ids', async () => {
    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({
        expectedDraftRevision: 0,
        content: {
          community: {
            pillars: {
              $op: 'items',
              update: [{ id: 'unknown-pillar', fields: { title: 'Unknown' } }],
            },
          },
        },
      });

    expect(response.status).toBe(400);
    expect(prisma.websiteDraftWorkspace.updateMany).not.toHaveBeenCalled();
  });

  it('preserves blank patch values and rejects invalid values without saving', async () => {
    const invalidContent = { ...validContent, hero: { heading: '' } };
    const blankResponse = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 0, content: invalidContent });

    expect(blankResponse.status).toBe(200);
    expect(blankResponse.body.content.hero.heading).toBe(validContent.hero.heading);

    prisma.websiteDraftWorkspace.updateMany.mockClear();
    const invalidResponse = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({
        expectedDraftRevision: 0,
        content: { hero: { heading: 42 } },
      });

    expect(invalidResponse.status).toBe(400);
    expect(prisma.websiteDraftWorkspace.updateMany).not.toHaveBeenCalled();
  });

  it('returns 409 for a stale draft revision without replacing references or auditing a save', async () => {
    prisma.websiteDraftWorkspace.updateMany.mockResolvedValue({ count: 0 });

    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 0, content: validContent });

    expect(response.status).toBe(409);
    expect(prisma.websiteContentImageReference.deleteMany).not.toHaveBeenCalled();
    expect(prisma.websiteAuditLog.create).not.toHaveBeenCalled();
  });

  it('requires SuperAdmin for draft save and preview', async () => {
    const noToken = await request(app).put('/api/admin/website/draft');
    const wrongRole = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('Teacher')}`)
      .send({ expectedDraftRevision: 0, content: validContent });
    const previewNoToken = await request(app).get('/api/admin/website/draft/preview');
    const previewWrongRole = await request(app)
      .get('/api/admin/website/draft/preview')
      .set('Authorization', `Bearer ${createToken('Teacher')}`);

    expect(noToken.status).toBe(401);
    expect(wrongRole.status).toBe(403);
    expect(previewNoToken.status).toBe(401);
    expect(previewWrongRole.status).toBe(403);
    expect(prisma.websiteDraftWorkspace.updateMany).not.toHaveBeenCalled();
  });

  it('returns the draft only through the protected preview endpoint', async () => {
    prisma.websiteDraftWorkspace.upsert.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000003',
      documentId: '00000000-0000-4000-8000-000000000002',
      content: validContent,
      draftRevision: 4,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });

    const response = await request(app)
      .get('/api/admin/website/draft/preview')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ draftRevision: 4, content: validContent });
    expect(response.body).not.toHaveProperty('published');
    expect(prisma.websiteDocument.findUnique).not.toHaveBeenCalled();
  });

  it('updates only draft image references and retains references for published versions', async () => {
    const contentWithAsset = {
      ...validContent,
      hero: {
        ...validContent.hero,
        slides: validContent.hero.slides.map((slide, index) => (
          index === 0
            ? {
              ...slide,
              image: {
                ...slide.image,
                assetId: '00000000-0000-4000-8000-000000000005',
              },
            }
            : slide
        )),
      },
    };
    prisma.websiteAsset.findMany.mockResolvedValue([
      { id: '00000000-0000-4000-8000-000000000005', status: 'active' },
    ]);

    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 0, content: contentWithAsset });

    expect(response.status).toBe(200);
    expect(prisma.websiteContentImageReference.deleteMany).toHaveBeenCalledWith({
      where: { draftWorkspaceId: '00000000-0000-4000-8000-000000000003' },
    });
    expect(prisma.websiteContentImageReference.createMany).toHaveBeenCalledWith({
      data: [{
        assetId: '00000000-0000-4000-8000-000000000005',
        draftWorkspaceId: '00000000-0000-4000-8000-000000000003',
        sectionId: 'hero',
        fieldPath: 'slides.0.image',
        sortOrder: 0,
        isEnabled: true,
        altText: 'Illustrative campus placeholder',
      }],
    });
    expect(prisma.websiteVersion.create).not.toHaveBeenCalled();
  });

  it('accepts a single image override and records its placement reference', async () => {
    const assetId = '00000000-0000-4000-8000-000000000005';
    prisma.websiteAsset.findMany.mockResolvedValue([{ id: assetId, status: 'active' }]);

    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({
        expectedDraftRevision: 0,
        content: { about: { image: { assetId } } },
      });

    expect(response.status).toBe(200);
    expect(prisma.websiteDraftWorkspace.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          content: { about: { image: { assetId } } },
        }),
      }),
    );
    expect(prisma.websiteContentImageReference.createMany).toHaveBeenCalledWith({
      data: [{
        assetId,
        draftWorkspaceId: '00000000-0000-4000-8000-000000000003',
        sectionId: 'about',
        fieldPath: 'image',
        sortOrder: 0,
        isEnabled: true,
        altText: 'Illustrative classroom placeholder photo, not a photograph of Biyyaf Secondary School',
      }],
    });
  });

  it('rejects image overrides that reference unavailable assets', async () => {
    const response = await request(app)
      .put('/api/admin/website/draft')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({
        expectedDraftRevision: 0,
        content: {
          about: {
            image: { assetId: '00000000-0000-4000-8000-000000000005' },
          },
        },
      });

    expect(response.status).toBe(400);
    expect(prisma.websiteDraftWorkspace.updateMany).not.toHaveBeenCalled();
  });

  it('publishes atomically, retaining draft revision and creating version, audit, and outbox', async () => {
    prisma.websiteDraftWorkspace.findUnique.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000003',
      content: validContent,
      draftRevision: 7,
    });

    const response = await request(app)
      .post('/api/admin/website/publish')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 7, expectedPublishedVersionNumber: 0 });

    expect(response.status).toBe(200);
    expect(response.body.publishedVersionNumber).toBe(1);
    expect(response.body.draftRevision).toBe(7);
    expect(prisma.websiteVersion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          documentId: '00000000-0000-4000-8000-000000000002',
          versionNumber: 1,
          content: validContent,
        }),
      }),
    );
    expect(prisma.websiteDocument.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          currentPublishedVersionId: response.body.version.id,
          publishedVersionNumber: 1,
        },
      }),
    );
    expect(prisma.websiteAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'published', outcome: 'success' }),
      }),
    );
    expect(prisma.websitePublishOutbox.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          versionId: response.body.version.id,
          eventType: 'website_published',
        }),
      }),
    );
    expect(prisma.websiteDraftWorkspace.updateMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { timeout: 30000 },
    );

    const publicResponse = await request(app).get('/api/website/public');
    expect(publicResponse.body.version.versionNumber).toBe(1);
    expect(publicResponse.body.content).toEqual(validContent);
  });

  it('propagates publish transaction failures', async () => {
    const failure = new Error('published version write failed');
    prisma.websiteDraftWorkspace.findUnique.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000003',
      content: validContent,
      draftRevision: 7,
    });
    prisma.websiteVersion.create.mockRejectedValueOnce(failure);

    await expect(websiteService.publishWebsite({
      expectedDraftRevision: 7,
      expectedPublishedVersionNumber: 0,
      actorId: '00000000-0000-4000-8000-000000000001',
    })).rejects.toBe(failure);

    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { timeout: 30000 },
    );
    expect(prisma.websiteDocument.update).not.toHaveBeenCalled();
  });

  it('copies draft image references to the new published version', async () => {
    const assetId = '00000000-0000-4000-8000-000000000005';
    const content = {
      ...validContent,
      hero: {
        ...validContent.hero,
        slides: validContent.hero.slides.map((slide, index) => (
          index === 0
            ? {
              ...slide,
              image: { ...slide.image, assetId },
            }
            : slide
        )),
      },
    };
    const draftReference = {
      assetId,
      sectionId: 'hero',
      fieldPath: 'slides.0.image',
      sortOrder: 0,
      isEnabled: true,
      altText: 'Illustrative campus placeholder',
    };
    prisma.websiteDraftWorkspace.findUnique.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000003',
      content,
      draftRevision: 7,
    });
    prisma.websiteContentImageReference.findMany.mockResolvedValue([draftReference]);
    prisma.websiteAsset.findMany.mockResolvedValue([{ id: assetId, status: 'active' }]);

    const response = await request(app)
      .post('/api/admin/website/publish')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 7, expectedPublishedVersionNumber: 0 });

    expect(response.status).toBe(200);
    expect(prisma.websiteContentImageReference.createMany).toHaveBeenCalledWith({
      data: [{
        ...draftReference,
        versionId: response.body.version.id,
      }],
    });
    expect(prisma.websiteVersion.create.mock.invocationCallOrder[0])
      .toBeLessThan(prisma.websiteContentImageReference.createMany.mock.invocationCallOrder[0]);
    expect(prisma.websiteContentImageReference.createMany.mock.invocationCallOrder[0])
      .toBeLessThan(prisma.websiteDocument.update.mock.invocationCallOrder[0]);
    expect(prisma.websiteContentImageReference.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects unauthorized publication', async () => {
    const response = await request(app)
      .post('/api/admin/website/publish')
      .set('Authorization', `Bearer ${createToken('Teacher')}`)
      .send({ expectedDraftRevision: 0, expectedPublishedVersionNumber: 0 });

    expect(response.status).toBe(403);
    expect(prisma.websiteVersion.create).not.toHaveBeenCalled();
  });

  it('returns 409 when the draft revision is stale at publish time', async () => {
    prisma.websiteDraftWorkspace.findUnique.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000003',
      content: validContent,
      draftRevision: 8,
    });

    const response = await request(app)
      .post('/api/admin/website/publish')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 7, expectedPublishedVersionNumber: 0 });

    expect(response.status).toBe(409);
    expect(prisma.websiteVersion.create).not.toHaveBeenCalled();
  });

  it('returns 409 when the published version number is stale', async () => {
    mockPublishedVersionNumber = 2;
    prisma.websiteDraftWorkspace.findUnique.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000003',
      content: validContent,
      draftRevision: 7,
    });

    const response = await request(app)
      .post('/api/admin/website/publish')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 7, expectedPublishedVersionNumber: 1 });

    expect(response.status).toBe(409);
    expect(prisma.websiteVersion.create).not.toHaveBeenCalled();
  });

  it('serializes competing publications so only one matching request succeeds', async () => {
    prisma.websiteDraftWorkspace.findUnique.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000003',
      content: validContent,
      draftRevision: 7,
    });
    const publishRequest = () => request(app)
      .post('/api/admin/website/publish')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 7, expectedPublishedVersionNumber: 0 });

    const responses = await Promise.all([publishRequest(), publishRequest()]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(prisma.websiteVersion.create).toHaveBeenCalledTimes(1);
  });

  it('returns a selected immutable historical snapshot only to SuperAdmin', async () => {
    const versionId = '00000000-0000-4000-8000-000000000010';
    mockHistoricalVersion = {
      id: versionId,
      versionNumber: 3,
      publishedAt: new Date('2026-01-01T00:00:00.000Z'),
      publishedById: '00000000-0000-4000-8000-000000000001',
      content: validContent,
    };

    const unauthorized = await request(app)
      .get(`/api/admin/website/versions/${versionId}`)
      .set('Authorization', `Bearer ${createToken('Teacher')}`);
    const response = await request(app)
      .get(`/api/admin/website/versions/${versionId}`)
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`);

    expect(unauthorized.status).toBe(403);
    expect(response.status).toBe(200);
    expect(response.body.versionNumber).toBe(3);
    expect(response.body.content).toEqual(validContent);
    expect(response.body).not.toHaveProperty('draft');
    expect(prisma.websiteVersion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: versionId,
          document: { slug: 'biyyaf-landing-page' },
        },
      }),
    );
  });

  it('restores a historical version into draft without changing publication or history references', async () => {
    const versionId = '00000000-0000-4000-8000-000000000010';
    const historicalContent = {
      ...validContent,
      hero: { ...validContent.hero, heading: 'Historical heading' },
    };
    const assetId = '00000000-0000-4000-8000-000000000005';
    const contentWithHistoricalAsset = {
      ...historicalContent,
      hero: {
        ...historicalContent.hero,
        slides: historicalContent.hero.slides.map((slide, index) => (
          index === 0
            ? {
              ...slide,
              image: { ...slide.image, assetId },
            }
            : slide
        )),
      },
    };
    const publishedBeforeRestore = {
      versionNumber: 2,
      publishedAt: new Date('2025-12-01T00:00:00.000Z'),
      content: validContent,
    };
    mockCurrentPublishedVersion = publishedBeforeRestore;
    mockPublishedVersionNumber = 2;
    mockHistoricalVersion = {
      id: versionId,
      versionNumber: 1,
      content: contentWithHistoricalAsset,
      publishedAt: new Date('2025-11-01T00:00:00.000Z'),
      publishedById: '00000000-0000-4000-8000-000000000001',
    };
    prisma.websiteDraftWorkspace.findUnique
      .mockResolvedValueOnce({
        id: '00000000-0000-4000-8000-000000000003',
        draftRevision: 5,
      })
      .mockResolvedValueOnce({
        id: '00000000-0000-4000-8000-000000000003',
        documentId: '00000000-0000-4000-8000-000000000002',
        content: contentWithHistoricalAsset,
        draftRevision: 6,
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      });
    prisma.websiteAsset.findMany.mockResolvedValue([{ id: assetId, status: 'soft_deleted' }]);
    prisma.websiteVersion.findFirst.mockResolvedValue(mockHistoricalVersion);

    const response = await request(app)
      .post(`/api/admin/website/versions/${versionId}/restore`)
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({ expectedDraftRevision: 5 });

    expect(response.status).toBe(200);
    expect(response.body.draftRevision).toBe(6);
    expect(response.body.content).toEqual(contentWithHistoricalAsset);
    expect(prisma.websiteDraftWorkspace.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: '00000000-0000-4000-8000-000000000003',
          draftRevision: 5,
        },
      }),
    );
    expect(prisma.websiteContentImageReference.deleteMany).toHaveBeenCalledWith({
      where: { draftWorkspaceId: '00000000-0000-4000-8000-000000000003' },
    });
    expect(prisma.websiteContentImageReference.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ assetId, draftWorkspaceId: '00000000-0000-4000-8000-000000000003' })],
    });
    expect(prisma.websiteVersion.create).not.toHaveBeenCalled();
    expect(prisma.websiteDocument.update).not.toHaveBeenCalled();
    expect(prisma.websiteAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'version_restored',
          versionId,
          metadata: expect.objectContaining({
            sourceVersionId: versionId,
            draftRevision: 6,
          }),
        }),
      }),
    );
    expect(mockCurrentPublishedVersion).toBe(publishedBeforeRestore);
    expect(mockHistoricalVersion.content).toEqual(contentWithHistoricalAsset);
    expect(prisma.websiteVersion.update).not.toHaveBeenCalled();
    expect(prisma.websiteVersion.deleteMany).not.toHaveBeenCalled();

    const publicResponse = await request(app).get('/api/website/public');
    expect(publicResponse.status).toBe(200);
    expect(publicResponse.body.version.versionNumber).toBe(2);
    expect(publicResponse.body.content).toEqual(validContent);
  });

  it('requires SuperAdmin authorization before accepting image uploads', async () => {
    const file = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    const unauthorized = await request(app)
      .post('/api/admin/website/images')
      .attach('file', file, { filename: 'campus.jpg', contentType: 'image/jpeg' });
    const wrongRole = await request(app)
      .post('/api/admin/website/images')
      .set('Authorization', `Bearer ${createToken('Teacher')}`)
      .field('altText', 'Campus building')
      .attach('file', file, { filename: 'campus.jpg', contentType: 'image/jpeg' });

    expect(unauthorized.status).toBe(401);
    expect(wrongRole.status).toBe(403);
    expect(websiteImageStorage.uploadWebsiteImage).not.toHaveBeenCalled();
  });

  it('rejects disallowed image types and files without a valid image signature', async () => {
    const invalidExtension = await request(app)
      .post('/api/admin/website/images')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .field('altText', 'Campus building')
      .attach('file', Buffer.from('<svg></svg>'), {
        filename: 'campus.svg',
        contentType: 'image/svg+xml',
      });
    const invalidSignature = await request(app)
      .post('/api/admin/website/images')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .field('altText', 'Campus building')
      .attach('file', Buffer.from('not an image'), {
        filename: 'campus.jpg',
        contentType: 'image/jpeg',
      });

    expect(invalidExtension.status).toBe(400);
    expect(invalidSignature.status).toBe(400);
    expect(websiteImageStorage.uploadWebsiteImage).not.toHaveBeenCalled();
  });

  it('rejects image uploads larger than 4 MB', async () => {
    const response = await request(app)
      .post('/api/admin/website/images')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .field('altText', 'Campus building')
      .attach('file', Buffer.alloc((4 * 1024 * 1024) + 1, 0xff), {
        filename: 'campus.jpg',
        contentType: 'image/jpeg',
      });

    expect(response.status).toBe(413);
    expect(websiteImageStorage.uploadWebsiteImage).not.toHaveBeenCalled();
  });

  it('uploads a valid image and persists storage and alt-text metadata', async () => {
    const response = await request(app)
      .post('/api/admin/website/images')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .field('altText', 'North campus entrance')
      .attach('file', Buffer.from([0xff, 0xd8, 0xff, 0x00]), {
        filename: 'campus.jpeg',
        contentType: 'image/jpeg',
      });

    expect(response.status).toBe(201);
    expect(response.body.defaultAltText).toBe('North campus entrance');
    expect(response.body.secureUrl).toContain('https://');
    expect(prisma.websiteAsset.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        storageProvider: 'cloudinary',
        storageKey: 'biyyaf-website/asset-test',
        defaultAltText: 'North campus entrance',
        mimeType: 'image/jpeg',
        format: 'jpg',
        uploadedById: '00000000-0000-4000-8000-000000000001',
        status: 'active',
      }),
    });
  });

  it('selects, replaces, and removes only draft image references with revision checks', async () => {
    const firstAssetId = '00000000-0000-4000-8000-000000000005';
    const secondAssetId = '00000000-0000-4000-8000-000000000006';
    let draftRevision = 1;
    let draftContent = structuredClone(validContent);
    prisma.websiteDraftWorkspace.findUnique.mockImplementation(async () => ({
      id: '00000000-0000-4000-8000-000000000003',
      documentId: '00000000-0000-4000-8000-000000000002',
      content: draftContent,
      draftRevision,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }));
    prisma.websiteDraftWorkspace.updateMany.mockImplementation(async ({ where, data }) => {
      if (where.draftRevision !== draftRevision) return { count: 0 };
      draftContent = data.content;
      draftRevision += 1;
      return { count: 1 };
    });
    prisma.websiteAsset.findMany.mockResolvedValue([
      { id: firstAssetId, status: 'active' },
      { id: secondAssetId, status: 'active' },
    ]);

    const updateReference = (expectedDraftRevision, assetId) => request(app)
      .put('/api/admin/website/draft/images/reference')
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`)
      .send({
        expectedDraftRevision,
        sectionId: 'hero',
        fieldPath: 'slides.0.image',
        assetId,
        sortOrder: 0,
        isEnabled: true,
        altText: 'Biyyaf campus entrance',
      });

    const selected = await updateReference(1, firstAssetId);
    const replaced = await updateReference(2, secondAssetId);
    const removed = await updateReference(3, null);

    expect(selected.status).toBe(200);
    expect(replaced.status).toBe(200);
    expect(removed.status).toBe(200);
    expect(prisma.websiteContentImageReference.createMany).toHaveBeenNthCalledWith(1, {
      data: [expect.objectContaining({ assetId: firstAssetId, draftWorkspaceId: '00000000-0000-4000-8000-000000000003' })],
    });
    expect(prisma.websiteContentImageReference.createMany).toHaveBeenNthCalledWith(2, {
      data: [expect.objectContaining({ assetId: secondAssetId, draftWorkspaceId: '00000000-0000-4000-8000-000000000003' })],
    });
    expect(prisma.websiteContentImageReference.createMany).toHaveBeenCalledTimes(2);
    expect(prisma.websiteContentImageReference.deleteMany).toHaveBeenCalledTimes(3);
    expect(prisma.websiteVersion.update).not.toHaveBeenCalled();
  });

  it('soft-deletes assets while retaining their database record', async () => {
    const assetId = '00000000-0000-4000-8000-000000000005';
    prisma.websiteAsset.findUnique.mockResolvedValue({
      id: assetId,
      storageProvider: 'cloudinary',
      storageKey: 'biyyaf-website/asset-test',
      status: 'active',
    });

    const response = await request(app)
      .delete(`/api/admin/website/images/${assetId}`)
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('soft_deleted');
    expect(prisma.websiteAsset.update).toHaveBeenCalledWith({
      where: { id: assetId },
      data: { status: 'soft_deleted', softDeletedAt: expect.any(Date) },
    });
    expect(prisma.websiteAsset.delete).not.toHaveBeenCalled();
    expect(websiteImageStorage.deleteWebsiteImage).not.toHaveBeenCalled();
  });

  it.each(['current draft', 'published website', 'retained version'])(
    'prevents permanent deletion while an image is referenced by the %s',
    async () => {
    const assetId = '00000000-0000-4000-8000-000000000005';
    prisma.websiteAsset.findUnique.mockResolvedValue({
      id: assetId,
      storageProvider: 'cloudinary',
      storageKey: 'biyyaf-website/asset-test',
      status: 'soft_deleted',
    });
    prisma.websiteContentImageReference.count.mockResolvedValue(1);

    const response = await request(app)
      .delete(`/api/admin/website/images/${assetId}/permanent`)
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`);

    expect(response.status).toBe(409);
    expect(response.body.message).toMatch(/current draft or published website, or a retained version/);
    expect(prisma.websiteContentImageReference.count).toHaveBeenCalledWith({ where: { assetId } });
    expect(prisma.websiteAsset.delete).not.toHaveBeenCalled();
    expect(websiteImageStorage.deleteWebsiteImage).not.toHaveBeenCalled();
    },
  );

  it('protects permanent image deletion with SuperAdmin authorization', async () => {
    const assetId = '00000000-0000-4000-8000-000000000005';
    const response = await request(app)
      .delete(`/api/admin/website/images/${assetId}/permanent`)
      .set('Authorization', `******'Teacher')}`);

    expect(response.status).toBe(401);
    expect(prisma.websiteContentImageReference.count).not.toHaveBeenCalled();
    expect(websiteImageStorage.deleteWebsiteImage).not.toHaveBeenCalled();
  });

  it('permanently deletes an unreferenced asset from Cloudinary and the database', async () => {
    const assetId = '00000000-0000-4000-8000-000000000005';
    let assetStatus = 'soft_deleted';
    prisma.websiteAsset.findUnique.mockResolvedValue({
      id: assetId,
      storageProvider: 'cloudinary',
      storageKey: 'biyyaf-website/asset-test',
      get status() { return assetStatus; },
    });
    prisma.websiteAsset.update.mockImplementation(async ({ data }) => {
      assetStatus = data.status;
      return { id: assetId, status: assetStatus };
    });

    const response = await request(app)
      .delete(`/api/admin/website/images/${assetId}/permanent`)
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`);

    expect(response.status).toBe(200);
    expect(websiteImageStorage.deleteWebsiteImage).toHaveBeenCalledWith('biyyaf-website/asset-test');
    expect(prisma.websiteAsset.delete).toHaveBeenCalledWith({ where: { id: assetId } });
  });

  it('retains the asset with retryable cleanup status when Cloudinary deletion fails', async () => {
    const assetId = '00000000-0000-4000-8000-000000000005';
    prisma.websiteAsset.findUnique.mockResolvedValue({
      id: assetId,
      storageProvider: 'cloudinary',
      storageKey: 'biyyaf-website/asset-test',
      status: 'soft_deleted',
    });
    websiteImageStorage.deleteWebsiteImage.mockRejectedValue(new Error('provider unavailable'));

    const response = await request(app)
      .delete(`/api/admin/website/images/${assetId}/permanent`)
      .set('Authorization', `Bearer ${createToken('SuperAdmin')}`);

    expect(response.status).toBe(502);
    expect(prisma.websiteAsset.update).toHaveBeenCalledWith({
      where: { id: assetId },
      data: { status: 'cleanup_failed' },
    });
    expect(prisma.websiteAsset.delete).not.toHaveBeenCalled();
  });
});
