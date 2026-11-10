const { z } = require('zod');

const versionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

const shortTextSchema = z.string().trim().min(1).max(200);
const textSchema = z.string().trim().min(1).max(5000);
const contentItemIdSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const imageSchema = z.object({
  assetId: z.string().uuid().nullable(),
  altText: textSchema,
  sortOrder: z.number().int().nonnegative(),
  isEnabled: z.boolean(),
}).strict();
// Objects merge recursively. Arrays replace wholesale or accept {$op: "items"} targeted edits.
const websiteContentPatchSchema = z.object({
  expectedDraftRevision: z.number().int().min(0).max(2147483646),
  content: z.record(z.string(), z.unknown()),
}).strict();

const websiteContentSchema = z.object({
  header: z.object({
    logo: imageSchema,
    schoolName: textSchema,
    location: textSchema,
    tagline: textSchema,
    navigation: z.array(z.object({
      id: z.enum(['home', 'about', 'academics', 'studentLife', 'community', 'contact']),
      label: shortTextSchema,
    }).strict()).length(6),
  }).strict(),
  hero: z.object({
    eyebrow: textSchema,
    accreditationLabel: shortTextSchema,
    heading: textSchema,
    description: textSchema,
    primaryButtonLabel: shortTextSchema,
    secondaryButtonLabel: shortTextSchema,
    slides: z.array(z.object({
      id: contentItemIdSchema.optional(),
      name: shortTextSchema,
      image: imageSchema,
    }).strict()).min(1).max(10),
    principles: z.array(z.object({
      id: z.enum(['faith', 'knowledge', 'character', 'civic']),
      title: shortTextSchema,
      detail: shortTextSchema,
    }).strict()).length(4),
  }).strict(),
  about: z.object({
    kicker: shortTextSchema,
    heading: textSchema,
    paragraphs: z.array(textSchema).min(1).max(10),
    image: imageSchema,
    imageCaption: textSchema,
    mottoLabel: shortTextSchema,
    motto: textSchema,
    mottoDescription: textSchema,
    values: z.array(z.object({
      id: contentItemIdSchema.optional(),
      title: shortTextSchema,
      description: textSchema,
    }).strict()).min(1).max(8),
  }).strict(),
  academics: z.object({
    kicker: shortTextSchema,
    heading: textSchema,
    introduction: textSchema,
    lowerSecondary: z.object({
      gradeLabel: shortTextSchema,
      tierLabel: shortTextSchema,
      title: textSchema,
      description: textSchema,
      pillarsHeading: shortTextSchema,
      pillars: z.array(z.object({
        id: contentItemIdSchema.optional(),
        title: shortTextSchema,
        detail: textSchema,
      }).strict()).length(4),
      footerTitle: shortTextSchema,
      footerDescription: shortTextSchema,
      footerLabel: shortTextSchema,
    }).strict(),
    upperSecondary: z.object({
      gradeLabel: shortTextSchema,
      tierLabel: shortTextSchema,
      title: textSchema,
      description: textSchema,
      streams: z.array(z.object({
        id: contentItemIdSchema.optional(),
        title: shortTextSchema,
        description: textSchema,
      }).strict()).min(1).max(8),
      footerTitle: shortTextSchema,
      footerDescription: shortTextSchema,
      footerLabel: shortTextSchema,
    }).strict(),
  }).strict(),
  studentLife: z.object({
    kicker: shortTextSchema,
    heading: textSchema,
    introduction: textSchema,
    badge: shortTextSchema,
    feature: z.object({
      image: imageSchema,
      kicker: shortTextSchema,
      imageCaption: textSchema,
      title: shortTextSchema,
      description: textSchema,
    }).strict(),
    features: z.array(z.object({
      id: contentItemIdSchema.optional(),
      title: shortTextSchema,
      description: textSchema,
    }).strict()).min(1).max(12),
  }).strict(),
  community: z.object({
    kicker: shortTextSchema,
    heading: textSchema,
    introduction: textSchema,
    pillars: z.array(z.object({
      id: contentItemIdSchema.optional(),
      label: shortTextSchema,
      title: shortTextSchema,
      description: textSchema,
      value: shortTextSchema,
    }).strict()).min(1).max(12),
  }).strict(),
  directory: z.object({
    kicker: shortTextSchema,
    heading: textSchema,
    introduction: textSchema,
    schoolLabel: shortTextSchema,
    schoolName: textSchema,
    accreditation: textSchema,
    contacts: z.array(z.object({
      id: z.enum(['location', 'telephone', 'email', 'website']),
      label: shortTextSchema,
      value: textSchema,
      secondary: textSchema.nullable(),
      href: z.string().max(512).regex(/^(#|https:\/\/|mailto:|tel:)/).nullable(),
    }).strict()).length(4),
    portal: z.object({
      label: shortTextSchema,
      title: textSchema,
      description: textSchema,
      status: shortTextSchema,
      platform: shortTextSchema,
    }).strict(),
  }).strict(),
  footer: z.object({
    logo: imageSchema,
    brandName: textSchema,
    motto: textSchema,
    description: textSchema,
    accreditation: shortTextSchema,
    registration: shortTextSchema,
    linksHeading: shortTextSchema,
    links: z.array(z.object({
      id: z.enum(['about', 'academics', 'studentLife', 'community']),
      label: shortTextSchema,
    }).strict()).length(4),
    contactHeading: shortTextSchema,
    location: textSchema,
    telephone: textSchema,
    email: textSchema,
    hours: textSchema,
    copyright: textSchema,
    informationLinkLabel: shortTextSchema,
    socialLinks: z.array(z.object({
      id: z.enum(['facebook', 'instagram', 'youtube', 'tiktok', 'linkedin', 'x', 'other']),
      label: shortTextSchema,
      href: z.string().trim().url().max(512).regex(/^https:\/\//i),
    }).strict()).max(12),
  }).strict(),
}).strict().superRefine((content, context) => {
  const collections = [
    { path: ['header', 'navigation'], items: content.header.navigation },
    { path: ['hero', 'principles'], items: content.hero.principles },
    { path: ['directory', 'contacts'], items: content.directory.contacts },
    { path: ['footer', 'links'], items: content.footer.links },
    { path: ['footer', 'socialLinks'], items: content.footer.socialLinks },
    { path: ['hero', 'slides'], items: content.hero.slides },
    { path: ['about', 'values'], items: content.about.values },
    { path: ['academics', 'lowerSecondary', 'pillars'], items: content.academics.lowerSecondary.pillars },
    { path: ['academics', 'upperSecondary', 'streams'], items: content.academics.upperSecondary.streams },
    { path: ['studentLife', 'features'], items: content.studentLife.features },
    { path: ['community', 'pillars'], items: content.community.pillars },
  ];

  for (const collection of collections) {
    const ids = collection.items.map((item) => item.id).filter(Boolean);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({
        code: 'custom',
        path: collection.path,
        message: 'Items must have unique identifiers.',
      });
    }
  }
});

const saveWebsiteDraftRequestSchema = websiteContentPatchSchema;

const publishWebsiteRequestSchema = z.object({
  expectedDraftRevision: z.number().int().min(0).max(2147483646),
  expectedPublishedVersionNumber: z.number().int().min(0).max(2147483646),
}).strict();

const restoreWebsiteVersionRequestSchema = z.object({
  expectedDraftRevision: z.number().int().min(0).max(2147483646),
}).strict();

const websiteVersionIdParamsSchema = z.object({
  versionId: z.string().uuid(),
}).strict();

const websiteAssetIdParamsSchema = z.object({
  assetId: z.string().uuid(),
}).strict();

const websiteImageUploadSchema = z.object({
  altText: z.string().trim().min(1).max(500),
}).strict();

const websiteImageReferenceSchema = z.object({
  expectedDraftRevision: z.number().int().min(0).max(2147483646),
  sectionId: z.enum(['header', 'hero', 'about', 'studentLife', 'footer']),
  fieldPath: z.string().trim().min(1).max(64),
  assetId: z.string().uuid().nullable(),
  sortOrder: z.number().int().nonnegative().max(1000),
  isEnabled: z.boolean(),
  altText: z.string().trim().min(1).max(500),
}).strict().superRefine((data, context) => {
  const validPaths = {
    header: /^logo$/,
    hero: /^slides\.(0|[1-9]\d*)\.image$/,
    about: /^image$/,
    studentLife: /^feature\.image$/,
    footer: /^logo$/,
  };
  if (!validPaths[data.sectionId].test(data.fieldPath)) {
    context.addIssue({
      code: 'custom',
      path: ['fieldPath'],
      message: 'Image placement does not match the selected section.',
    });
  }
});

const publicWebsiteResponseSchema = z.discriminatedUnion('published', [
  z.object({
    published: z.literal(false),
    version: z.null(),
    content: z.null(),
  }),
  z.object({
    published: z.literal(true),
    version: z.object({
      versionNumber: z.number().int().positive(),
      publishedAt: z.string().datetime(),
    }),
    content: websiteContentSchema,
    images: z.array(z.object({
      assetId: z.string().uuid(),
      secureUrl: z.string().url(),
    })),
  }),
]);

const websiteDraftResponseSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  content: websiteContentSchema,
  draftRevision: z.number().int().nonnegative(),
  updatedAt: z.string().datetime(),
});

const websitePreviewResponseSchema = z.object({
  draftRevision: z.number().int().nonnegative(),
  content: websiteContentSchema,
});

const websiteVersionDetailResponseSchema = z.object({
  id: z.string().uuid(),
  versionNumber: z.number().int().positive(),
  publishedAt: z.string().datetime(),
  publishedById: z.string().uuid().nullable(),
  content: websiteContentSchema,
});

const websitePublishResponseSchema = z.object({
  version: websiteVersionDetailResponseSchema,
  draftRevision: z.number().int().nonnegative(),
  publishedVersionNumber: z.number().int().positive(),
});

const websiteAssetResponseSchema = z.object({
  id: z.string().uuid(),
  secureUrl: z.string().url(),
  originalFilename: z.string().nullable(),
  defaultAltText: z.string(),
  mimeType: z.string(),
  format: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fileSizeBytes: z.number().int().positive(),
  status: z.string(),
  createdAt: z.string().datetime(),
});

const websiteAssetsResponseSchema = z.object({
  assets: z.array(websiteAssetResponseSchema),
});

const websiteVersionsResponseSchema = z.object({
  versions: z.array(z.object({
    id: z.string().uuid(),
    versionNumber: z.number().int().positive(),
    publishedAt: z.string().datetime(),
    publishedById: z.string().uuid().nullable(),
  })),
});

const validateWebsiteVersionsQuery = (req, res, next) => {
  const result = versionsQuerySchema.safeParse(req.query);
  if (!result.success) {
    return res.status(400).json({
      message: 'Validation error',
      errors: result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  req.websiteQuery = result.data;
  return next();
};

const validateWebsiteDraftBody = (req, res, next) => {
  const result = saveWebsiteDraftRequestSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      message: 'Validation error',
      errors: result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  req.websiteDraft = result.data;
  return next();
};

function validateSchema(schema, requestKey, requestTarget) {
  return (req, res, next) => {
    const result = schema.safeParse(req[requestTarget]);
    if (!result.success) {
      return res.status(400).json({
        message: 'Validation error',
        errors: result.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    req[requestKey] = result.data;
    return next();
  };
}

const validateWebsiteImageUpload = (req, res, next) => {
  const result = websiteImageUploadSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      message: 'Validation error',
      errors: result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  if (!req.file) {
    return res.status(400).json({ message: 'An image file is required.' });
  }
  req.websiteImage = result.data;
  return next();
};

const validateWebsiteImageReference = (req, res, next) => {
  const result = websiteImageReferenceSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      message: 'Validation error',
      errors: result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  req.websiteImageReference = result.data;
  return next();
};

module.exports = {
  publicWebsiteResponseSchema,
  saveWebsiteDraftRequestSchema,
  publishWebsiteRequestSchema,
  restoreWebsiteVersionRequestSchema,
  websiteVersionIdParamsSchema,
  websiteAssetIdParamsSchema,
  websiteImageUploadSchema,
  websiteImageReferenceSchema,
  validateWebsiteVersionsQuery,
  validateWebsiteDraftBody,
  validatePublishWebsiteBody: validateSchema(publishWebsiteRequestSchema, 'websitePublish', 'body'),
  validateRestoreWebsiteBody: validateSchema(restoreWebsiteVersionRequestSchema, 'websiteRestore', 'body'),
  validateWebsiteVersionParams: validateSchema(websiteVersionIdParamsSchema, 'websiteVersionParams', 'params'),
  validateWebsiteAssetParams: validateSchema(websiteAssetIdParamsSchema, 'websiteAssetParams', 'params'),
  validateWebsiteImageUpload,
  validateWebsiteImageReference,
  websiteContentSchema,
  websiteContentPatchSchema,
  websiteDraftResponseSchema,
  websitePreviewResponseSchema,
  websiteVersionDetailResponseSchema,
  websitePublishResponseSchema,
  websiteAssetResponseSchema,
  websiteAssetsResponseSchema,
  websiteVersionsResponseSchema,
};
