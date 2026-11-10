const prisma = require('../prisma');
const { websiteContentSchema } = require('../utils/websiteValidation');
const { websiteDefaults } = require('../utils/websiteDefaults');

const WEBSITE_DOCUMENT_SLUG = 'biyyaf-landing-page';

class StaleWebsiteDraftError extends Error {
  constructor() {
    super('The website draft has changed. Reload the latest draft before saving.');
    this.name = 'StaleWebsiteDraftError';
  }
}

class InvalidWebsiteAssetError extends Error {
  constructor() {
    super('One or more image assets are missing or unavailable.');
    this.name = 'InvalidWebsiteAssetError';
  }
}

class WebsiteVersionNotFoundError extends Error {
  constructor() {
    super('Published website version was not found.');
    this.name = 'WebsiteVersionNotFoundError';
  }
}

class InvalidWebsiteSnapshotError extends Error {
  constructor() {
    super('The stored website content or image references are invalid.');
    this.name = 'InvalidWebsiteSnapshotError';
  }
}

function getDraftImageReferences(content, draftWorkspaceId) {
  const placements = [
    { image: content.header.logo, sectionId: 'header', fieldPath: 'logo' },
    ...content.hero.slides.map((slide, index) => ({
      image: slide.image,
      sectionId: 'hero',
      fieldPath: `slides.${index}.image`,
    })),
    {
      image: content.about.image,
      sectionId: 'about',
      fieldPath: 'image',
    },
    {
      image: content.studentLife.feature.image,
      sectionId: 'studentLife',
      fieldPath: 'feature.image',
    },
    { image: content.footer.logo, sectionId: 'footer', fieldPath: 'logo' },
  ];

  return placements
    .filter(({ image }) => image.assetId)
    .map(({ image, sectionId, fieldPath }) => ({
      assetId: image.assetId,
      draftWorkspaceId,
      sectionId,
      fieldPath,
      sortOrder: image.sortOrder,
      isEnabled: image.isEnabled,
      altText: image.altText,
    }));
}

function mergeWebsiteContent(base, patch, fieldPath = []) {
  if (Array.isArray(patch)) return structuredClone(patch);
  if (Array.isArray(base) && patch && typeof patch === 'object' && patch.$op === 'items') {
    return applyWebsiteArrayOperations(base, patch);
  }
  if (!patch || typeof patch !== 'object') {
    if (patch === null && fieldPath.at(-1) !== 'assetId') return base;
    if (typeof patch === 'string' && patch.trim() === '') return base;
    return patch;
  }

  const hasBaseObject = base && typeof base === 'object' && !Array.isArray(base);
  const merged = hasBaseObject ? structuredClone(base) : {};
  for (const [key, value] of Object.entries(patch)) {
    const nextValue = mergeWebsiteContent(merged[key], value, [...fieldPath, key]);
    if (nextValue === undefined) delete merged[key];
    else merged[key] = nextValue;
  }
  return Object.keys(merged).length === 0 && !hasBaseObject ? undefined : merged;
}

function applyWebsiteArrayOperations(base, operations) {
  const allowedKeys = new Set(['$op', 'update', 'remove', 'append']);
  if (Object.keys(operations).some((key) => !allowedKeys.has(key))) {
    throw new InvalidWebsiteSnapshotError();
  }
  const updates = operations.update ?? [];
  const removals = operations.remove ?? [];
  const additions = operations.append ?? [];
  if (
    !Array.isArray(updates)
    || !Array.isArray(removals)
    || !Array.isArray(additions)
    || updates.some((entry) => (
      !entry || typeof entry !== 'object' || Array.isArray(entry)
      || typeof entry.id !== 'string'
      || !entry.fields || typeof entry.fields !== 'object' || Array.isArray(entry.fields)
      || Object.prototype.hasOwnProperty.call(entry.fields, 'id')
    ))
    || removals.some((id) => typeof id !== 'string')
    || additions.some((entry) => (
      !entry || typeof entry !== 'object' || Array.isArray(entry)
      || typeof entry.id !== 'string'
    ))
  ) {
    throw new InvalidWebsiteSnapshotError();
  }

  const operationIds = [
    ...updates.map((entry) => entry.id),
    ...removals,
    ...additions.map((entry) => entry.id),
  ];
  if (new Set(operationIds).size !== operationIds.length) {
    throw new InvalidWebsiteSnapshotError();
  }

  const result = structuredClone(base);
  for (const { id, fields } of updates) {
    const index = result.findIndex((item) => item?.id === id);
    if (index < 0) throw new InvalidWebsiteSnapshotError();
    result[index] = mergeWebsiteContent(result[index], fields);
  }
  for (const id of removals) {
    const index = result.findIndex((item) => item?.id === id);
    if (index < 0) throw new InvalidWebsiteSnapshotError();
    result.splice(index, 1);
  }
  for (const item of additions) {
    if (result.some((existing) => existing?.id === item.id)) {
      throw new InvalidWebsiteSnapshotError();
    }
    result.push(structuredClone(item));
  }
  return result;
}

function resolveWebsiteContent(content) {
  const result = websiteContentSchema.safeParse(
    mergeWebsiteContent(websiteDefaults, content || {}),
  );
  if (!result.success) throw new InvalidWebsiteSnapshotError();
  return result.data;
}

function materializeArrayOperations(base, patch) {
  if (Array.isArray(patch)) return structuredClone(patch);
  if (!patch || typeof patch !== 'object') return patch;
  if (Array.isArray(base) && patch.$op === 'items') {
    return applyWebsiteArrayOperations(base, patch);
  }

  const result = {};
  for (const [key, value] of Object.entries(patch)) {
    result[key] = materializeArrayOperations(base?.[key], value);
  }
  return result;
}

function applyWebsiteContentPatch(currentContent, patch) {
  const resolvedCurrent = resolveWebsiteContent(currentContent || {});
  const normalizedPatch = materializeArrayOperations(resolvedCurrent, patch);
  const overrides = mergeWebsiteContent(currentContent || {}, normalizedPatch);
  resolveWebsiteContent(overrides);
  return overrides;
}

function getVersionImageReferences(content, versionId) {
  return getDraftImageReferences(content, null).map((reference) => {
    const { draftWorkspaceId, ...versionReference } = reference;
    return { ...versionReference, versionId };
  });
}

function areImageReferencesEqual(expectedReferences, actualReferences) {
  const normalize = (references) => references.map((reference) => ({
    assetId: reference.assetId,
    sectionId: reference.sectionId,
    fieldPath: reference.fieldPath,
    sortOrder: reference.sortOrder,
    isEnabled: reference.isEnabled,
    altText: reference.altText,
  })).sort((left, right) => (
    `${left.sectionId}:${left.fieldPath}:${left.sortOrder}:${left.assetId}`
      .localeCompare(`${right.sectionId}:${right.fieldPath}:${right.sortOrder}:${right.assetId}`)
  ));

  return JSON.stringify(normalize(expectedReferences)) === JSON.stringify(normalize(actualReferences));
}

async function lockWebsiteRows(transaction, documentId, draftId) {
  await transaction.$queryRaw`SELECT "id" FROM website_cms."WebsiteDocument" WHERE "id" = ${documentId} FOR UPDATE`;
  await transaction.$queryRaw`SELECT "id" FROM website_cms."WebsiteDraftWorkspace" WHERE "id" = ${draftId} FOR UPDATE`;
}

async function lockAndGetAssets(transaction, assetIds) {
  const sortedAssetIds = [...new Set(assetIds)].sort();
  for (const assetId of sortedAssetIds) {
    await transaction.$queryRaw`SELECT "id" FROM website_cms."WebsiteAsset" WHERE "id" = ${assetId} FOR UPDATE`;
  }
  if (sortedAssetIds.length === 0) return [];
  return transaction.websiteAsset.findMany({
    where: { id: { in: sortedAssetIds } },
    select: { id: true, status: true },
  });
}

function assertAssetsUsable(assets, assetIds, { allowSoftDeletedIds = new Set() } = {}) {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return assetIds.every((assetId) => {
    const asset = byId.get(assetId);
    if (!asset) return false;
    return asset.status === 'active'
      || (asset.status === 'soft_deleted' && allowSoftDeletedIds.has(assetId));
  });
}

async function getOrCreateWebsiteRootAndDraft(transaction) {
  const document = await transaction.websiteDocument.upsert({
    where: { slug: WEBSITE_DOCUMENT_SLUG },
    update: {},
    create: { slug: WEBSITE_DOCUMENT_SLUG },
    select: { id: true },
  });

  const draft = await transaction.websiteDraftWorkspace.upsert({
    where: { documentId: document.id },
    update: {},
    create: {
      documentId: document.id,
      content: {},
      draftRevision: 0,
    },
    select: { id: true },
  });

  await lockWebsiteRows(transaction, document.id, draft.id);
  return { documentId: document.id, draftId: draft.id };
}

async function ensureWebsiteDraft() {
  return prisma.$transaction(async (transaction) => {
    const document = await transaction.websiteDocument.upsert({
      where: { slug: WEBSITE_DOCUMENT_SLUG },
      update: {},
      create: { slug: WEBSITE_DOCUMENT_SLUG },
      select: { id: true },
    });

    const draft = await transaction.websiteDraftWorkspace.upsert({
      where: { documentId: document.id },
      update: {},
      create: {
        documentId: document.id,
        content: {},
        draftRevision: 0,
      },
      select: {
        id: true,
        documentId: true,
        content: true,
        draftRevision: true,
        updatedAt: true,
      },
    });

    return { ...draft, content: resolveWebsiteContent(draft.content) };
  });
}

function updateDraftImage(content, { sectionId, fieldPath, assetId, sortOrder, isEnabled, altText }) {
  const nextContent = structuredClone(content);
  let target;

  if (sectionId === 'hero') {
    const match = /^slides\.(0|[1-9]\d*)\.image$/.exec(fieldPath);
    const slide = match ? nextContent.hero.slides[Number(match[1])] : null;
    target = slide?.image;
  } else if (sectionId === 'about' && fieldPath === 'image') {
    target = nextContent.about.image;
  } else if (sectionId === 'studentLife' && fieldPath === 'feature.image') {
    target = nextContent.studentLife.feature.image;
  } else if (sectionId === 'header' && fieldPath === 'logo') {
    target = nextContent.header.logo;
  } else if (sectionId === 'footer' && fieldPath === 'logo') {
    target = nextContent.footer.logo;
  }

  if (!target) throw new InvalidWebsiteSnapshotError();
  Object.assign(target, { assetId, sortOrder, isEnabled, altText });
  return nextContent;
}

async function updateDraftImageReference({
  expectedDraftRevision,
  sectionId,
  fieldPath,
  assetId,
  sortOrder,
  isEnabled,
  altText,
  actorId,
}) {
  return prisma.$transaction(async (transaction) => {
    const { documentId, draftId } = await getOrCreateWebsiteRootAndDraft(transaction);
    const draft = await transaction.websiteDraftWorkspace.findUnique({
      where: { id: draftId },
      select: { id: true, content: true, draftRevision: true },
    });
    if (!draft || draft.draftRevision !== expectedDraftRevision) {
      throw new StaleWebsiteDraftError();
    }

    const currentContent = resolveWebsiteContent(draft.content);
    const content = updateDraftImage(currentContent, {
      sectionId,
      fieldPath,
      assetId,
      sortOrder,
      isEnabled,
      altText,
    });
    const imageOverride = sectionId === 'hero'
      ? (() => {
        const slideIndex = Number(/^slides\.(\d+)\.image$/.exec(fieldPath)?.[1]);
        const slide = content.hero.slides[slideIndex];
        const existingSlide = currentContent.hero.slides[slideIndex];
        return slide?.id && existingSlide?.id
          ? {
            hero: {
              slides: {
                $op: 'items',
                update: [{ id: slide.id, fields: { image: slide.image } }],
              },
            },
          }
          : { hero: { slides: content.hero.slides } };
      })()
      : sectionId === 'about'
        ? { about: { image: content.about.image } }
        : sectionId === 'studentLife'
          ? { studentLife: { feature: { image: content.studentLife.feature.image } } }
          : sectionId === 'header'
            ? { header: { logo: content.header.logo } }
            : { footer: { logo: content.footer.logo } };
    const contentOverrides = applyWebsiteContentPatch(draft.content, imageOverride);
    const resolvedContent = resolveWebsiteContent(contentOverrides);
    const references = getDraftImageReferences(resolvedContent, draft.id);
    const assetIds = [...new Set(references.map((reference) => reference.assetId))];
    const assets = await lockAndGetAssets(transaction, assetIds);
    if (!assertAssetsUsable(assets, assetIds)) throw new InvalidWebsiteAssetError();

    const updateResult = await transaction.websiteDraftWorkspace.updateMany({
      where: { id: draft.id, draftRevision: expectedDraftRevision },
      data: {
        content: contentOverrides,
        draftRevision: { increment: 1 },
        updatedById: actorId,
      },
    });
    if (updateResult.count !== 1) throw new StaleWebsiteDraftError();

    await transaction.websiteContentImageReference.deleteMany({
      where: { draftWorkspaceId: draft.id },
    });
    if (references.length > 0) {
      await transaction.websiteContentImageReference.createMany({ data: references });
    }

    const updatedDraft = await transaction.websiteDraftWorkspace.findUnique({
      where: { id: draft.id },
      select: {
        id: true,
        documentId: true,
        content: true,
        draftRevision: true,
        updatedAt: true,
      },
    });
    await transaction.websiteAuditLog.create({
      data: {
        documentId,
        actorId,
        action: assetId ? 'draft_image_reference_updated' : 'draft_image_reference_removed',
        outcome: 'success',
        summary: 'Landing page draft image reference updated.',
        metadata: { sectionId, fieldPath, draftRevision: updatedDraft.draftRevision },
      },
    });
    return { ...updatedDraft, content: resolvedContent };
  });
}

async function saveWebsiteDraft({ content, expectedDraftRevision, actorId }) {
  return prisma.$transaction(async (transaction) => {
    const document = await transaction.websiteDocument.upsert({
      where: { slug: WEBSITE_DOCUMENT_SLUG },
      update: {},
      create: { slug: WEBSITE_DOCUMENT_SLUG },
      select: { id: true },
    });

    const draft = await transaction.websiteDraftWorkspace.upsert({
      where: { documentId: document.id },
      update: {},
      create: {
        documentId: document.id,
        content: {},
        draftRevision: 0,
      },
      select: { id: true, content: true },
    });

    const contentOverrides = applyWebsiteContentPatch(draft.content, content);
    const resolvedContent = resolveWebsiteContent(contentOverrides);
    const references = getDraftImageReferences(resolvedContent, draft.id);
    const oldReferences = await transaction.websiteContentImageReference.findMany({
      where: { draftWorkspaceId: draft.id },
      select: { assetId: true },
    });
    const previouslyReferencedAssets = new Set(oldReferences.map((reference) => reference.assetId));
    const assetIds = [...new Set(references.map((reference) => reference.assetId))];
    const assets = await lockAndGetAssets(transaction, assetIds);
    if (!assertAssetsUsable(assets, assetIds, { allowSoftDeletedIds: previouslyReferencedAssets })) {
      throw new InvalidWebsiteAssetError();
    }

    const updateResult = await transaction.websiteDraftWorkspace.updateMany({
      where: {
        id: draft.id,
        draftRevision: expectedDraftRevision,
      },
      data: {
        content: contentOverrides,
        draftRevision: { increment: 1 },
        updatedById: actorId,
      },
    });

    if (updateResult.count !== 1) {
      throw new StaleWebsiteDraftError();
    }

    await transaction.websiteContentImageReference.deleteMany({
      where: { draftWorkspaceId: draft.id },
    });
    if (references.length > 0) {
      await transaction.websiteContentImageReference.createMany({
        data: references,
      });
    }

    const updatedDraft = await transaction.websiteDraftWorkspace.findUnique({
      where: { id: draft.id },
      select: {
        id: true,
        documentId: true,
        content: true,
        draftRevision: true,
        updatedAt: true,
      },
    });

    await transaction.websiteAuditLog.create({
      data: {
        documentId: document.id,
        actorId,
        action: 'draft_saved',
        outcome: 'success',
        summary: 'Landing page draft saved.',
        metadata: { draftRevision: updatedDraft.draftRevision },
      },
    });

    return { ...updatedDraft, content: resolvedContent };
  }, { timeout: 30000 });
}

async function publishWebsite({ expectedDraftRevision, expectedPublishedVersionNumber, actorId }) {
  try {
    return await prisma.$transaction(async (transaction) => {
      const { documentId, draftId } = await getOrCreateWebsiteRootAndDraft(transaction);
      const [document, draft] = await Promise.all([
        transaction.websiteDocument.findUnique({
          where: { id: documentId },
          select: { id: true, publishedVersionNumber: true },
        }),
        transaction.websiteDraftWorkspace.findUnique({
          where: { id: draftId },
          select: { id: true, content: true, draftRevision: true },
        }),
      ]);

      if (
        !document
        || !draft
        || draft.draftRevision !== expectedDraftRevision
        || document.publishedVersionNumber !== expectedPublishedVersionNumber
      ) {
        throw new StaleWebsiteDraftError();
      }

      const content = resolveWebsiteContent(draft.content);

      const draftReferences = await transaction.websiteContentImageReference.findMany({
        where: { draftWorkspaceId: draft.id },
        select: {
          assetId: true,
          sectionId: true,
          fieldPath: true,
          sortOrder: true,
          isEnabled: true,
          altText: true,
        },
      });
      const expectedReferences = getDraftImageReferences(content, draft.id);
      if (!areImageReferencesEqual(expectedReferences, draftReferences)) {
        throw new InvalidWebsiteSnapshotError();
      }

      if (draftReferences.length > 0) {
        const assetIds = [...new Set(draftReferences.map((reference) => reference.assetId))];
        const assets = await lockAndGetAssets(transaction, assetIds);
        if (!assertAssetsUsable(assets, assetIds, { allowSoftDeletedIds: new Set(assetIds) })) {
          throw new InvalidWebsiteAssetError();
        }
      }

      const versionNumber = document.publishedVersionNumber + 1;
      const version = await transaction.websiteVersion.create({
        data: {
          documentId,
          versionNumber,
          content: draft.content,
          publishedById: actorId,
        },
        select: {
          id: true,
          versionNumber: true,
          publishedAt: true,
          publishedById: true,
          content: true,
        },
      });

      if (draftReferences.length > 0) {
        await transaction.websiteContentImageReference.createMany({
          data: draftReferences.map((reference) => ({
            ...reference,
            versionId: version.id,
          })),
        });
      }

      await transaction.websiteDocument.update({
        where: { id: documentId },
        data: {
          currentPublishedVersionId: version.id,
          publishedVersionNumber: versionNumber,
        },
      });

      await transaction.websiteAuditLog.create({
        data: {
          documentId,
          versionId: version.id,
          actorId,
          action: 'published',
          outcome: 'success',
          summary: `Landing page version ${versionNumber} published.`,
          metadata: {
            versionNumber,
            draftRevision: draft.draftRevision,
          },
        },
      });

      await transaction.websitePublishOutbox.create({
        data: {
          documentId,
          versionId: version.id,
          eventType: 'website_published',
        },
      });

      return {
        version: {
          ...version,
          publishedAt: version.publishedAt.toISOString(),
          content,
        },
        draftRevision: draft.draftRevision,
        publishedVersionNumber: versionNumber,
      };
    }, { timeout: 30000 });
  } catch (error) {
    if (error?.code === 'P2002' || error?.code === 'P2034') {
      throw new StaleWebsiteDraftError();
    }
    throw error;
  }
}

async function getWebsiteVersion(versionId) {
  const version = await prisma.websiteVersion.findFirst({
    where: {
      id: versionId,
      document: { slug: WEBSITE_DOCUMENT_SLUG },
    },
    select: {
      id: true,
      versionNumber: true,
      publishedAt: true,
      publishedById: true,
      content: true,
    },
  });

  if (!version) throw new WebsiteVersionNotFoundError();

  const content = resolveWebsiteContent(version.content);

  return {
    ...version,
    publishedAt: version.publishedAt.toISOString(),
    content,
  };
}

async function restoreWebsiteVersion({ versionId, expectedDraftRevision, actorId }) {
  return prisma.$transaction(async (transaction) => {
    const document = await transaction.websiteDocument.findUnique({
      where: { slug: WEBSITE_DOCUMENT_SLUG },
      select: { id: true },
    });
    if (!document) throw new WebsiteVersionNotFoundError();

    await transaction.$queryRaw`SELECT "id" FROM website_cms."WebsiteDocument" WHERE "id" = ${document.id} FOR UPDATE`;

    const draft = await transaction.websiteDraftWorkspace.upsert({
      where: { documentId: document.id },
      update: {},
      create: {
        documentId: document.id,
        content: {},
        draftRevision: 0,
      },
      select: { id: true },
    });

    await transaction.$queryRaw`SELECT "id" FROM website_cms."WebsiteDraftWorkspace" WHERE "id" = ${draft.id} FOR UPDATE`;

    const [currentDraft, version] = await Promise.all([
      transaction.websiteDraftWorkspace.findUnique({
        where: { id: draft.id },
        select: { id: true, draftRevision: true },
      }),
      transaction.websiteVersion.findFirst({
        where: { id: versionId, documentId: document.id },
        select: {
          id: true,
          versionNumber: true,
          content: true,
        },
      }),
    ]);

    if (!version) throw new WebsiteVersionNotFoundError();
    if (!currentDraft || currentDraft.draftRevision !== expectedDraftRevision) {
      throw new StaleWebsiteDraftError();
    }

    const content = resolveWebsiteContent(version.content);

    const references = getDraftImageReferences(content, draft.id);
    if (references.length > 0) {
      const assetIds = [...new Set(references.map((reference) => reference.assetId))];
      const assets = await lockAndGetAssets(transaction, assetIds);
      if (!assertAssetsUsable(assets, assetIds, { allowSoftDeletedIds: new Set(assetIds) })) {
        throw new InvalidWebsiteAssetError();
      }
    }

    const updateResult = await transaction.websiteDraftWorkspace.updateMany({
      where: { id: draft.id, draftRevision: expectedDraftRevision },
      data: {
        content,
        draftRevision: { increment: 1 },
        updatedById: actorId,
      },
    });
    if (updateResult.count !== 1) throw new StaleWebsiteDraftError();

    await transaction.websiteContentImageReference.deleteMany({
      where: { draftWorkspaceId: draft.id },
    });
    if (references.length > 0) {
      await transaction.websiteContentImageReference.createMany({ data: references });
    }

    const restoredDraft = await transaction.websiteDraftWorkspace.findUnique({
      where: { id: draft.id },
      select: {
        id: true,
        documentId: true,
        content: true,
        draftRevision: true,
        updatedAt: true,
      },
    });

    await transaction.websiteAuditLog.create({
      data: {
        documentId: document.id,
        versionId: version.id,
        actorId,
        action: 'version_restored',
        outcome: 'success',
        summary: `Draft restored from published version ${version.versionNumber}.`,
        metadata: {
          sourceVersionId: version.id,
          sourceVersionNumber: version.versionNumber,
          draftRevision: restoredDraft.draftRevision,
        },
      },
    });

    return { ...restoredDraft, content };
  });
}

async function getPublishedWebsite() {
  const document = await prisma.websiteDocument.findUnique({
    where: { slug: WEBSITE_DOCUMENT_SLUG },
    select: {
      currentPublishedVersion: {
        select: {
          versionNumber: true,
          publishedAt: true,
          content: true,
          imageReferences: {
            select: {
              assetId: true,
              sectionId: true,
              fieldPath: true,
              sortOrder: true,
              isEnabled: true,
              altText: true,
              asset: { select: { secureUrl: true } },
            },
          },
        },
      },
    },
  });

  const version = document?.currentPublishedVersion;
  if (!version) {
    return { published: false, version: null, content: null };
  }

  const content = resolveWebsiteContent(version.content);
  const imageReferences = version.imageReferences || [];
  if (!areImageReferencesEqual(getVersionImageReferences(content, 'published'), imageReferences)
    || imageReferences.some((reference) => !reference.asset?.secureUrl)) {
    throw new InvalidWebsiteSnapshotError();
  }

  return {
    published: true,
    version: {
      versionNumber: version.versionNumber,
      publishedAt: version.publishedAt.toISOString(),
    },
    content,
    images: [...new Map(
      imageReferences.map((reference) => [
        reference.assetId,
        { assetId: reference.assetId, secureUrl: reference.asset.secureUrl },
      ]),
    ).values()],
  };
}

async function getWebsiteVersions(limit) {
  const versions = await prisma.websiteVersion.findMany({
    where: { document: { slug: WEBSITE_DOCUMENT_SLUG } },
    orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
    take: limit,
    select: {
      id: true,
      versionNumber: true,
      publishedAt: true,
      publishedById: true,
    },
  });

  return {
    versions: versions.map((version) => ({
      ...version,
      publishedAt: version.publishedAt.toISOString(),
    })),
  };
}

module.exports = {
  ensureWebsiteDraft,
  saveWebsiteDraft,
  updateDraftImageReference,
  publishWebsite,
  getWebsiteVersion,
  restoreWebsiteVersion,
  getPublishedWebsite,
  getWebsiteVersions,
  StaleWebsiteDraftError,
  InvalidWebsiteAssetError,
  WebsiteVersionNotFoundError,
  InvalidWebsiteSnapshotError,
  mergeWebsiteContent,
  resolveWebsiteContent,
};
