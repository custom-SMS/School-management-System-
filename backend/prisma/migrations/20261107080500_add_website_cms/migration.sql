BEGIN;

CREATE SCHEMA IF NOT EXISTS website_cms;

CREATE TABLE website_cms."WebsiteDocument" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "currentPublishedVersionId" TEXT,
    "publishedVersionNumber" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WebsiteDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE website_cms."WebsiteDraftWorkspace" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "draftRevision" INTEGER NOT NULL DEFAULT 0,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WebsiteDraftWorkspace_pkey" PRIMARY KEY ("id")
);

CREATE TABLE website_cms."WebsiteVersion" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "publishedById" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WebsiteVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE website_cms."WebsiteAsset" (
    "id" TEXT NOT NULL,
    "storageProvider" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "secureUrl" TEXT NOT NULL,
    "originalFilename" TEXT,
    "defaultAltText" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "softDeletedAt" TIMESTAMP(3),
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WebsiteAsset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE website_cms."WebsiteContentImageReference" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "draftWorkspaceId" TEXT,
    "versionId" TEXT,
    "sectionId" TEXT NOT NULL,
    "fieldPath" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "altText" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WebsiteContentImageReference_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WebsiteContentImageReference_owner_check"
        CHECK (("draftWorkspaceId" IS NOT NULL) <> ("versionId" IS NOT NULL))
);

CREATE TABLE website_cms."WebsiteAuditLog" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionId" TEXT,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "summary" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WebsiteAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE website_cms."WebsitePublishOutbox" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WebsitePublishOutbox_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX website_cms."WebsiteDocument_slug_key"
CREATE UNIQUE INDEX "WebsiteDocument_slug_key"
    ON website_cms."WebsiteDocument"("slug");
CREATE UNIQUE INDEX website_cms."WebsiteDocument_currentPublishedVersionId_key"
CREATE UNIQUE INDEX "WebsiteDocument_currentPublishedVersionId_key"
    ON website_cms."WebsiteDocument"("currentPublishedVersionId");

CREATE UNIQUE INDEX website_cms."WebsiteDraftWorkspace_documentId_key"
CREATE UNIQUE INDEX "WebsiteDraftWorkspace_documentId_key"
    ON website_cms."WebsiteDraftWorkspace"("documentId");
CREATE INDEX website_cms."WebsiteDraftWorkspace_updatedAt_idx"
CREATE INDEX "WebsiteDraftWorkspace_updatedAt_idx"
    ON website_cms."WebsiteDraftWorkspace"("updatedAt");

CREATE UNIQUE INDEX website_cms."WebsiteVersion_documentId_versionNumber_key"
CREATE UNIQUE INDEX "WebsiteVersion_documentId_versionNumber_key"
    ON website_cms."WebsiteVersion"("documentId", "versionNumber");
CREATE INDEX website_cms."WebsiteVersion_documentId_publishedAt_idx"
CREATE INDEX "WebsiteVersion_documentId_publishedAt_idx"
    ON website_cms."WebsiteVersion"("documentId", "publishedAt");
CREATE UNIQUE INDEX website_cms."WebsiteVersion_id_documentId_key"
CREATE UNIQUE INDEX "WebsiteVersion_id_documentId_key"
    ON website_cms."WebsiteVersion"("id", "documentId");

CREATE UNIQUE INDEX website_cms."WebsiteAsset_storageProvider_storageKey_key"
CREATE UNIQUE INDEX "WebsiteAsset_storageProvider_storageKey_key"
    ON website_cms."WebsiteAsset"("storageProvider", "storageKey");
CREATE INDEX website_cms."WebsiteAsset_status_createdAt_idx"
CREATE INDEX "WebsiteAsset_status_createdAt_idx"
    ON website_cms."WebsiteAsset"("status", "createdAt");

CREATE INDEX website_cms."WebsiteContentImageReference_assetId_idx"
CREATE INDEX "WebsiteContentImageReference_assetId_idx"
    ON website_cms."WebsiteContentImageReference"("assetId");
CREATE INDEX website_cms."WebsiteContentImageReference_draftWorkspaceId_idx"
CREATE INDEX "WebsiteContentImageReference_draftWorkspaceId_idx"
    ON website_cms."WebsiteContentImageReference"("draftWorkspaceId");
CREATE INDEX website_cms."WebsiteContentImageReference_versionId_idx"
CREATE INDEX "WebsiteContentImageReference_versionId_idx"
    ON website_cms."WebsiteContentImageReference"("versionId");
CREATE UNIQUE INDEX website_cms."WebsiteContentImageReference_draftWorkspaceId_sectionId_fie_key"
CREATE UNIQUE INDEX "WebsiteContentImageReference_draftWorkspaceId_sectionId_fie_key"
    ON website_cms."WebsiteContentImageReference"("draftWorkspaceId", "sectionId", "fieldPath", "sortOrder");
CREATE UNIQUE INDEX website_cms."WebsiteContentImageReference_versionId_sectionId_fieldPath__key"
CREATE UNIQUE INDEX "WebsiteContentImageReference_versionId_sectionId_fieldPath__key"
    ON website_cms."WebsiteContentImageReference"("versionId", "sectionId", "fieldPath", "sortOrder");

CREATE INDEX website_cms."WebsiteAuditLog_documentId_createdAt_idx"
CREATE INDEX "WebsiteAuditLog_documentId_createdAt_idx"
    ON website_cms."WebsiteAuditLog"("documentId", "createdAt");
CREATE INDEX website_cms."WebsiteAuditLog_actorId_createdAt_idx"
CREATE INDEX "WebsiteAuditLog_actorId_createdAt_idx"
    ON website_cms."WebsiteAuditLog"("actorId", "createdAt");
CREATE INDEX website_cms."WebsiteAuditLog_action_createdAt_idx"
CREATE INDEX "WebsiteAuditLog_action_createdAt_idx"
    ON website_cms."WebsiteAuditLog"("action", "createdAt");

CREATE UNIQUE INDEX website_cms."WebsitePublishOutbox_versionId_eventType_key"
CREATE UNIQUE INDEX "WebsitePublishOutbox_versionId_eventType_key"
    ON website_cms."WebsitePublishOutbox"("versionId", "eventType");
CREATE INDEX website_cms."WebsitePublishOutbox_status_availableAt_idx"
CREATE INDEX "WebsitePublishOutbox_status_availableAt_idx"
    ON website_cms."WebsitePublishOutbox"("status", "availableAt");
CREATE INDEX website_cms."WebsitePublishOutbox_documentId_createdAt_idx"
CREATE INDEX "WebsitePublishOutbox_documentId_createdAt_idx"
    ON website_cms."WebsitePublishOutbox"("documentId", "createdAt");

ALTER TABLE website_cms."WebsiteDocument"
    ADD CONSTRAINT "WebsiteDocument_createdById_fkey"
        FOREIGN KEY ("createdById") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "WebsiteDocument_updatedById_fkey"
        FOREIGN KEY ("updatedById") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "WebsiteDocument_currentPublishedVersionId_fkey"
        FOREIGN KEY ("currentPublishedVersionId") REFERENCES website_cms."WebsiteVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "WebsiteDocument_currentPublishedVersionId_sameDocument_fkey"
        FOREIGN KEY ("currentPublishedVersionId", "id")
        REFERENCES website_cms."WebsiteVersion"("id", "documentId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE website_cms."WebsiteDraftWorkspace"
    ADD CONSTRAINT "WebsiteDraftWorkspace_documentId_fkey"
        FOREIGN KEY ("documentId") REFERENCES website_cms."WebsiteDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "WebsiteDraftWorkspace_updatedById_fkey"
        FOREIGN KEY ("updatedById") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE website_cms."WebsiteVersion"
    ADD CONSTRAINT "WebsiteVersion_documentId_fkey"
        FOREIGN KEY ("documentId") REFERENCES website_cms."WebsiteDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "WebsiteVersion_publishedById_fkey"
        FOREIGN KEY ("publishedById") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE website_cms."WebsiteAsset"
    ADD CONSTRAINT "WebsiteAsset_uploadedById_fkey"
        FOREIGN KEY ("uploadedById") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE website_cms."WebsiteContentImageReference"
    ADD CONSTRAINT "WebsiteContentImageReference_assetId_fkey"
        FOREIGN KEY ("assetId") REFERENCES website_cms."WebsiteAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "WebsiteContentImageReference_draftWorkspaceId_fkey"
        FOREIGN KEY ("draftWorkspaceId") REFERENCES website_cms."WebsiteDraftWorkspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "WebsiteContentImageReference_versionId_fkey"
        FOREIGN KEY ("versionId") REFERENCES website_cms."WebsiteVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE website_cms."WebsiteAuditLog"
    ADD CONSTRAINT "WebsiteAuditLog_documentId_fkey"
        FOREIGN KEY ("documentId") REFERENCES website_cms."WebsiteDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "WebsiteAuditLog_versionId_fkey"
        FOREIGN KEY ("versionId") REFERENCES website_cms."WebsiteVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "WebsiteAuditLog_actorId_fkey"
        FOREIGN KEY ("actorId") REFERENCES public."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE website_cms."WebsitePublishOutbox"
    ADD CONSTRAINT "WebsitePublishOutbox_documentId_fkey"
        FOREIGN KEY ("documentId") REFERENCES website_cms."WebsiteDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "WebsitePublishOutbox_versionId_fkey"
        FOREIGN KEY ("versionId") REFERENCES website_cms."WebsiteVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION website_cms.website_cms_reject_immutable_history_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
    -- Preserve immutable version/audit payloads while honoring their User
    -- foreign keys' ON DELETE SET NULL behavior for actor references.
    IF TG_OP = 'UPDATE' THEN
        IF TG_TABLE_NAME = 'WebsiteVersion' THEN
            IF OLD."publishedById" IS NOT NULL
               AND NEW."publishedById" IS NULL
               AND (to_jsonb(NEW) - 'publishedById') = (to_jsonb(OLD) - 'publishedById') THEN
                RETURN NEW;
            END IF;
        ELSIF TG_TABLE_NAME = 'WebsiteAuditLog' THEN
            IF OLD."actorId" IS NOT NULL
               AND NEW."actorId" IS NULL
               AND (to_jsonb(NEW) - 'actorId') = (to_jsonb(OLD) - 'actorId') THEN
                RETURN NEW;
            END IF;
        END IF;
    END IF;

    RAISE EXCEPTION 'CMS % rows are immutable and cannot be %',
        TG_TABLE_NAME, TG_OP
        USING ERRCODE = '55000';
END;
$function$;

CREATE TRIGGER "WebsiteDocument_prevent_delete"
    BEFORE DELETE ON website_cms."WebsiteDocument"
    FOR EACH ROW EXECUTE FUNCTION website_cms.website_cms_reject_immutable_history_change();
CREATE TRIGGER "WebsiteDocument_prevent_truncate"
    BEFORE TRUNCATE ON website_cms."WebsiteDocument"
    FOR EACH STATEMENT EXECUTE FUNCTION website_cms.website_cms_reject_immutable_history_change();

CREATE TRIGGER "WebsiteVersion_prevent_mutation"
    BEFORE UPDATE OR DELETE ON website_cms."WebsiteVersion"
    FOR EACH ROW EXECUTE FUNCTION website_cms.website_cms_reject_immutable_history_change();
CREATE TRIGGER "WebsiteVersion_prevent_truncate"
    BEFORE TRUNCATE ON website_cms."WebsiteVersion"
    FOR EACH STATEMENT EXECUTE FUNCTION website_cms.website_cms_reject_immutable_history_change();

CREATE TRIGGER "WebsiteAuditLog_prevent_mutation"
    BEFORE UPDATE OR DELETE ON website_cms."WebsiteAuditLog"
    FOR EACH ROW EXECUTE FUNCTION website_cms.website_cms_reject_immutable_history_change();
CREATE TRIGGER "WebsiteAuditLog_prevent_truncate"
    BEFORE TRUNCATE ON website_cms."WebsiteAuditLog"
    FOR EACH STATEMENT EXECUTE FUNCTION website_cms.website_cms_reject_immutable_history_change();

CREATE FUNCTION website_cms.website_cms_preserve_published_image_references()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
DECLARE
    referenced_version_number INTEGER;
    document_published_version_number INTEGER;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."versionId" IS NULL THEN
            RETURN NEW;
        END IF;

        SELECT version."versionNumber", document."publishedVersionNumber"
        INTO referenced_version_number, document_published_version_number
        FROM website_cms."WebsiteVersion" AS version
        JOIN website_cms."WebsiteDocument" AS document
            ON document."id" = version."documentId"
        WHERE version."id" = NEW."versionId"
        FOR UPDATE OF document;

        IF FOUND
           AND referenced_version_number = document_published_version_number + 1 THEN
            RETURN NEW;
        END IF;

        RAISE EXCEPTION 'Cannot add image references to a published CMS version'
            USING ERRCODE = '55000';
    END IF;

    IF TG_OP = 'DELETE' AND OLD."versionId" IS NULL THEN
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE'
       AND OLD."versionId" IS NULL
       AND NEW."versionId" IS NULL THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Published CMS image references are immutable'
        USING ERRCODE = '55000';
END;
$function$;

CREATE TRIGGER "WebsiteContentImageReference_preserve_published"
    BEFORE INSERT OR UPDATE OR DELETE ON website_cms."WebsiteContentImageReference"
    FOR EACH ROW EXECUTE FUNCTION website_cms.website_cms_preserve_published_image_references();
CREATE TRIGGER "WebsiteContentImageReference_prevent_truncate"
    BEFORE TRUNCATE ON website_cms."WebsiteContentImageReference"
    FOR EACH STATEMENT EXECUTE FUNCTION website_cms.website_cms_reject_immutable_history_change();

COMMIT;
