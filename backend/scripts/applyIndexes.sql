-- Non-destructive performance indexes for TN 38 District Portal (TNMSSA)
-- Safe to run multiple times without modifying or deleting any existing data.

CREATE INDEX IF NOT EXISTS "District_isActive_nameEn_idx"
  ON "District" ("isActive", "nameEn");

CREATE INDEX IF NOT EXISTS "DistrictAdministrator_isActive_districtId_sortOrder_idx"
  ON "DistrictAdministrator" ("isActive", "districtId", "sortOrder");

CREATE INDEX IF NOT EXISTS "OfficBearer_isActive_districtId_sortOrder_idx"
  ON "OfficBearer" ("isActive", "districtId", "sortOrder");

CREATE INDEX IF NOT EXISTS "WhatsappGroup_isActive_idx"
  ON "WhatsappGroup" ("isActive");

CREATE INDEX IF NOT EXISTS "News_isPublished_publishedAt_createdAt_idx"
  ON "News" ("isPublished", "publishedAt", "createdAt");

CREATE INDEX IF NOT EXISTS "Gallery_isPublished_category_createdAt_idx"
  ON "Gallery" ("isPublished", "category", "createdAt");

CREATE INDEX IF NOT EXISTS "Gallery_isPublished_mediaType_createdAt_idx"
  ON "Gallery" ("isPublished", "mediaType", "createdAt");

CREATE INDEX IF NOT EXISTS "uploaded_media_createdAt_idx"
  ON "uploaded_media" ("createdAt");
