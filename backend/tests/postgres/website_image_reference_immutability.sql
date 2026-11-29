-- Run only against an isolated PostgreSQL database whose name ends in
-- _test or _staging, after applying the CMS migration there.
-- In the same psql session, explicitly opt in with:
--   SET website_cms.allow_test_mutations = 'on';
-- Never run this script against production. All test rows are rolled back.
BEGIN;

DO $guard$
BEGIN
    IF current_database() !~* '(_test|_staging)$' THEN
        RAISE EXCEPTION
            'Refusing CMS regression test: database name must end in _test or _staging';
    END IF;

    IF current_setting('website_cms.allow_test_mutations', true) IS DISTINCT FROM 'on' THEN
        RAISE EXCEPTION
            'Refusing CMS regression test: set website_cms.allow_test_mutations=on in this session';
    END IF;
END;
$guard$;

DO $test$
DECLARE
    suffix TEXT := txid_current()::TEXT || '_' || pg_backend_pid()::TEXT;
    document_id TEXT := 'cms_ref_test_document_' || suffix;
    draft_id TEXT := 'cms_ref_test_draft_' || suffix;
    version_id TEXT := 'cms_ref_test_version_' || suffix;
    asset_id TEXT := 'cms_ref_test_asset_' || suffix;
    published_reference_id TEXT := 'cms_ref_test_published_ref_' || suffix;
    draft_reference_id TEXT := 'cms_ref_test_draft_ref_' || suffix;
    actual_alt_text TEXT;
BEGIN
    INSERT INTO website_cms."WebsiteDocument" ("id", "slug", "updatedAt")
    VALUES (document_id, 'cms-ref-test-' || suffix, CURRENT_TIMESTAMP);

    INSERT INTO website_cms."WebsiteDraftWorkspace" ("id", "documentId", "content", "updatedAt")
    VALUES (draft_id, document_id, '{}'::JSONB, CURRENT_TIMESTAMP);

    INSERT INTO website_cms."WebsiteAsset" (
        "id", "storageProvider", "storageKey", "secureUrl", "defaultAltText",
        "mimeType", "format", "width", "height", "fileSizeBytes", "updatedAt"
    ) VALUES (
        asset_id, 'test', 'test/' || suffix, 'https://example.invalid/test.png',
        'Test image', 'image/png', 'png', 1, 1, 1, CURRENT_TIMESTAMP
    );

    -- Simulate publishWebsite: create the next version, create its initial
    -- image references, then atomically advance the published version number.
    INSERT INTO website_cms."WebsiteVersion" ("id", "documentId", "versionNumber", "content")
    VALUES (version_id, document_id, 1, '{}'::JSONB);

    INSERT INTO website_cms."WebsiteContentImageReference" (
        "id", "assetId", "versionId", "sectionId", "fieldPath", "altText"
    ) VALUES (
        published_reference_id, asset_id, version_id, 'hero', 'slides.0.image', 'Published image'
    );

    UPDATE website_cms."WebsiteDocument"
    SET "currentPublishedVersionId" = version_id,
        "publishedVersionNumber" = 1
    WHERE "id" = document_id;

    -- A later INSERT into that now-published version must fail.
    BEGIN
        INSERT INTO website_cms."WebsiteContentImageReference" (
            "id", "assetId", "versionId", "sectionId", "fieldPath", "altText"
        ) VALUES (
            'cms_ref_test_late_insert_' || suffix,
            asset_id, version_id, 'about', 'image', 'Late image'
        );
        RAISE EXCEPTION 'Expected insertion into a published version to fail';
    EXCEPTION
        WHEN SQLSTATE '55000' THEN NULL;
    END;

    -- UPDATE and DELETE of the original published reference must still fail.
    BEGIN
        UPDATE website_cms."WebsiteContentImageReference"
        SET "altText" = 'Changed published image'
        WHERE "id" = published_reference_id;
        RAISE EXCEPTION 'Expected update of a published reference to fail';
    EXCEPTION
        WHEN SQLSTATE '55000' THEN NULL;
    END;

    BEGIN
        DELETE FROM website_cms."WebsiteContentImageReference"
        WHERE "id" = published_reference_id;
        RAISE EXCEPTION 'Expected deletion of a published reference to fail';
    EXCEPTION
        WHEN SQLSTATE '55000' THEN NULL;
    END;

    -- Draft references remain editable and deletable.
    INSERT INTO website_cms."WebsiteContentImageReference" (
        "id", "assetId", "draftWorkspaceId", "sectionId", "fieldPath", "altText"
    ) VALUES (
        draft_reference_id, asset_id, draft_id, 'about', 'image', 'Draft image'
    );

    UPDATE website_cms."WebsiteContentImageReference"
    SET "altText" = 'Edited draft image'
    WHERE "id" = draft_reference_id;

    SELECT "altText" INTO actual_alt_text
    FROM website_cms."WebsiteContentImageReference"
    WHERE "id" = draft_reference_id;

    IF actual_alt_text <> 'Edited draft image' THEN
        RAISE EXCEPTION 'Draft image reference update did not persist';
    END IF;

    DELETE FROM website_cms."WebsiteContentImageReference"
    WHERE "id" = draft_reference_id;
END;
$test$;

ROLLBACK;
