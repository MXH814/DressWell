-- AIDAP PostgreSQL 17 Baseline Migration for DressWell Foundation
-- Workspace: dandy-ivy-2dcdf546 (cn-beijing)

CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "authUserId" TEXT NOT NULL,
    "authProvider" TEXT NOT NULL DEFAULT 'supabase',
    "email" TEXT,
    "phone" TEXT,
    "displayName" TEXT,
    "avatarAssetId" TEXT,
    "isAnonymous" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'active',
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ImageAsset" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT,
    "assetGroupId" TEXT NOT NULL,
    "variantType" TEXT NOT NULL,
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "isPrimaryRecognitionAsset" BOOLEAN NOT NULL DEFAULT false,
    "sourceType" TEXT,
    "storageProvider" TEXT NOT NULL DEFAULT 'supabase',
    "bucketGroup" TEXT NOT NULL,
    "bucketName" TEXT,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT,
    "sizeBytes" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "sha256" TEXT,
    "uploadStatus" TEXT NOT NULL DEFAULT 'uploaded',
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(6),

    CONSTRAINT "ImageAsset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WardrobeItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "primaryAssetId" TEXT,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "brand" TEXT,
    "colorFamily" TEXT,
    "color" TEXT,
    "size" TEXT,
    "seasonTags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "styleTags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sceneTags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "attributes" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "notes" TEXT,
    "embeddingProvider" TEXT,
    "embeddingModel" TEXT,
    "embeddingDimension" INTEGER,
    "embeddingVector" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WardrobeItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QuerySession" (
    "id" TEXT NOT NULL,
    "assetId" TEXT,
    "userId" TEXT,
    "status" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "entrySource" TEXT NOT NULL,
    "categoryHint" TEXT,
    "currentTurnIndex" INTEGER NOT NULL DEFAULT 0,
    "degraded" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActiveAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuerySession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QueryImagePreprocessSnapshot" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "assetId" TEXT,
    "cropAssetId" TEXT,
    "selectedBox" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "detectedBoxes" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "selectionSource" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "imageWidth" INTEGER,
    "imageHeight" INTEGER,
    "embeddingProvider" TEXT,
    "embeddingModel" TEXT,
    "embeddingDimension" INTEGER,
    "embeddingVectorHash" TEXT,
    "embeddingVector" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "cropImageRef" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "rawMetadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QueryImagePreprocessSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductProfileSnapshot" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "brand" TEXT,
    "size" TEXT,
    "color" TEXT,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "styleTags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sceneTags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "confidence" DOUBLE PRECISION,
    "rawMetadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductProfileSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SessionTurn" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "turnIndex" INTEGER NOT NULL,
    "message" TEXT NOT NULL,
    "parsedFilter" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionTurn_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ConversationMessage" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "turnIndex" INTEGER NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConversationMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ConversationSummary" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "summaryText" TEXT NOT NULL,
    "summaryData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "coveredTurnIndex" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConversationSummary_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserProfileBlock" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "blockType" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'global',
    "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "source" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "sensitivity" TEXT NOT NULL DEFAULT 'low',
    "schemaVersion" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserProfileBlock_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserProfileIndex" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "blockId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'global',
    "blockType" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserProfileIndex_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserMemoryProposal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT,
    "turnIndex" INTEGER,
    "blockType" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'global',
    "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "sourceText" TEXT,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.7,
    "sensitivity" TEXT NOT NULL DEFAULT 'low',
    "schemaVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserMemoryProposal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserMemoryAuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "blockId" TEXT,
    "proposalId" TEXT,
    "action" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "beforeData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "afterData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserMemoryAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FilterSnapshot" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "turnIndex" INTEGER NOT NULL,
    "priceMin" TEXT,
    "priceMax" TEXT,
    "timeConstraintDays" INTEGER,
    "urgentDeliveryPreferred" BOOLEAN NOT NULL DEFAULT false,
    "stockOnly" BOOLEAN NOT NULL DEFAULT false,
    "shopType" TEXT,
    "color" TEXT,
    "brand" TEXT,
    "platform" TEXT,
    "sortRule" TEXT NOT NULL DEFAULT 'relevance_desc',
    "rawState" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FilterSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CandidateSnapshot" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "turnIndex" INTEGER NOT NULL,
    "degraded" BOOLEAN NOT NULL DEFAULT false,
    "appliedFilter" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CandidateItem" (
    "id" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "platformName" TEXT NOT NULL,
    "amount" TEXT NOT NULL,
    "amountValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'CNY',
    "shopName" TEXT,
    "shopType" TEXT,
    "stockStatus" TEXT NOT NULL,
    "coverImageUrl" TEXT,
    "productUrl" TEXT,
    "matchSummary" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "normalizedAttributes" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "rawPayload" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "recommendationReasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rank" INTEGER,
    "pageIndex" INTEGER,
    "productPoolKey" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SessionCartItem" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "candidateItemId" TEXT NOT NULL,
    "source" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionCartItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CandidatePaginationCursor" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "candidateSnapshotId" TEXT NOT NULL,
    "preprocessSnapshotId" TEXT,
    "filterHash" TEXT NOT NULL,
    "offset" INTEGER NOT NULL DEFAULT 0,
    "limit" INTEGER NOT NULL DEFAULT 30,
    "sortRule" TEXT,
    "exhausted" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "rawMetadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidatePaginationCursor_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductImportBatch" (
    "id" TEXT NOT NULL,
    "batchSource" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'completed',
    "totalCount" INTEGER NOT NULL DEFAULT 0,
    "succeededCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "rawMetadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductImportBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductPoolStatsSnapshot" (
    "id" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "generatedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductPoolStatsSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductImportChange" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "beforeData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "afterData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "rolledBackAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductImportChange_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "importBatchId" TEXT,
    "externalId" TEXT,
    "platform" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "priceAmount" TEXT NOT NULL,
    "priceValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'CNY',
    "stockStatus" TEXT NOT NULL,
    "shopName" TEXT,
    "shopType" TEXT,
    "productUrl" TEXT NOT NULL,
    "sourceImageUrl" TEXT,
    "imageBucketGroup" TEXT,
    "imageObjectKey" TEXT,
    "imagePublicUrl" TEXT,
    "tagStatus" TEXT NOT NULL DEFAULT 'pending',
    "brand" TEXT,
    "category" TEXT,
    "modelLine" TEXT,
    "colorFamily" TEXT,
    "colorway" TEXT,
    "shoeType" TEXT,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "normalizedTags" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "rawPayload" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "tagConfidence" DOUBLE PRECISION,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductTagAudit" (
    "id" TEXT NOT NULL,
    "productId" TEXT,
    "importBatchId" TEXT,
    "status" TEXT NOT NULL,
    "modelAData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "modelBData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "consensusData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "conflictData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductTagAudit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductImageEmbedding" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "styleId" TEXT,
    "imageRole" TEXT NOT NULL DEFAULT 'main',
    "embeddingKind" TEXT NOT NULL DEFAULT 'multimodal',
    "sourceImageUrl" TEXT,
    "imageBucketGroup" TEXT,
    "imageObjectKey" TEXT,
    "provider" TEXT NOT NULL,
    "modelName" TEXT,
    "dimension" INTEGER NOT NULL,
    "vector" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "vectorHash" TEXT,
    "qualityScore" DOUBLE PRECISION,
    "preprocessMeta" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductImageEmbedding_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExternalSnapshot" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "requestData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "responseData" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FallbackSnapshot" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FallbackSnapshot_pkey" PRIMARY KEY ("id")
);

-- Unique Indexes
CREATE UNIQUE INDEX "User_authUserId_key" ON "User"("authUserId");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "ProductProfileSnapshot_sessionId_key" ON "ProductProfileSnapshot"("sessionId");
CREATE UNIQUE INDEX "SessionCartItem_sessionId_candidateItemId_key" ON "SessionCartItem"("sessionId", "candidateItemId");

-- B-Tree & Composite Indexes
CREATE INDEX "User_authProvider_authUserId_idx" ON "User"("authProvider", "authUserId");
CREATE INDEX "User_status_idx" ON "User"("status");

CREATE INDEX "ImageAsset_ownerUserId_createdAt_idx" ON "ImageAsset"("ownerUserId", "createdAt");
CREATE INDEX "ImageAsset_ownerUserId_deletedAt_createdAt_idx" ON "ImageAsset"("ownerUserId", "deletedAt", "createdAt");
CREATE INDEX "ImageAsset_bucketGroup_objectKey_idx" ON "ImageAsset"("bucketGroup", "objectKey");
CREATE INDEX "ImageAsset_assetGroupId_variantType_idx" ON "ImageAsset"("assetGroupId", "variantType");
CREATE INDEX "ImageAsset_visibility_uploadStatus_idx" ON "ImageAsset"("visibility", "uploadStatus");

CREATE INDEX "WardrobeItem_userId_status_createdAt_idx" ON "WardrobeItem"("userId", "status", "createdAt");
CREATE INDEX "WardrobeItem_userId_category_idx" ON "WardrobeItem"("userId", "category");
CREATE INDEX "WardrobeItem_primaryAssetId_idx" ON "WardrobeItem"("primaryAssetId");

CREATE INDEX "QuerySession_userId_lastActiveAt_idx" ON "QuerySession"("userId", "lastActiveAt");
CREATE INDEX "QuerySession_assetId_idx" ON "QuerySession"("assetId");

CREATE INDEX "QueryImagePreprocessSnapshot_sessionId_createdAt_idx" ON "QueryImagePreprocessSnapshot"("sessionId", "createdAt");
CREATE INDEX "QueryImagePreprocessSnapshot_sessionId_status_createdAt_idx" ON "QueryImagePreprocessSnapshot"("sessionId", "status", "createdAt");
CREATE INDEX "QueryImagePreprocessSnapshot_assetId_idx" ON "QueryImagePreprocessSnapshot"("assetId");

CREATE INDEX "SessionTurn_sessionId_turnIndex_idx" ON "SessionTurn"("sessionId", "turnIndex");

CREATE INDEX "ConversationMessage_sessionId_turnIndex_idx" ON "ConversationMessage"("sessionId", "turnIndex");
CREATE INDEX "ConversationMessage_sessionId_createdAt_idx" ON "ConversationMessage"("sessionId", "createdAt");

CREATE INDEX "ConversationSummary_sessionId_coveredTurnIndex_idx" ON "ConversationSummary"("sessionId", "coveredTurnIndex");

CREATE INDEX "UserProfileBlock_userId_blockType_idx" ON "UserProfileBlock"("userId", "blockType");
CREATE INDEX "UserProfileBlock_userId_scope_status_idx" ON "UserProfileBlock"("userId", "scope", "status");

CREATE INDEX "UserProfileIndex_userId_key_value_idx" ON "UserProfileIndex"("userId", "key", "value");
CREATE INDEX "UserProfileIndex_blockId_idx" ON "UserProfileIndex"("blockId");

CREATE INDEX "UserMemoryProposal_userId_status_idx" ON "UserMemoryProposal"("userId", "status");
CREATE INDEX "UserMemoryProposal_sessionId_idx" ON "UserMemoryProposal"("sessionId");

CREATE INDEX "UserMemoryAuditLog_userId_createdAt_idx" ON "UserMemoryAuditLog"("userId", "createdAt");
CREATE INDEX "UserMemoryAuditLog_blockId_idx" ON "UserMemoryAuditLog"("blockId");
CREATE INDEX "UserMemoryAuditLog_proposalId_idx" ON "UserMemoryAuditLog"("proposalId");

CREATE INDEX "FilterSnapshot_sessionId_turnIndex_idx" ON "FilterSnapshot"("sessionId", "turnIndex");

CREATE INDEX "CandidateSnapshot_sessionId_turnIndex_idx" ON "CandidateSnapshot"("sessionId", "turnIndex");

CREATE INDEX "CandidateItem_snapshotId_idx" ON "CandidateItem"("snapshotId");
CREATE INDEX "CandidateItem_snapshotId_rank_idx" ON "CandidateItem"("snapshotId", "rank");
CREATE INDEX "CandidateItem_snapshotId_amountValue_idx" ON "CandidateItem"("snapshotId", "amountValue");
CREATE INDEX "CandidateItem_productPoolKey_idx" ON "CandidateItem"("productPoolKey");

CREATE INDEX "SessionCartItem_sessionId_createdAt_idx" ON "SessionCartItem"("sessionId", "createdAt");
CREATE INDEX "SessionCartItem_candidateItemId_idx" ON "SessionCartItem"("candidateItemId");

CREATE INDEX "CandidatePaginationCursor_sessionId_idx" ON "CandidatePaginationCursor"("sessionId");
CREATE INDEX "CandidatePaginationCursor_candidateSnapshotId_idx" ON "CandidatePaginationCursor"("candidateSnapshotId");
CREATE INDEX "CandidatePaginationCursor_expiresAt_idx" ON "CandidatePaginationCursor"("expiresAt");

CREATE INDEX "ProductImportBatch_createdAt_idx" ON "ProductImportBatch"("createdAt");

CREATE INDEX "ProductImportChange_batchId_createdAt_idx" ON "ProductImportChange"("batchId", "createdAt");
CREATE INDEX "ProductImportChange_productId_idx" ON "ProductImportChange"("productId");

CREATE INDEX "Product_platform_idx" ON "Product"("platform");
CREATE INDEX "Product_platform_externalId_idx" ON "Product"("platform", "externalId");
CREATE INDEX "Product_tagStatus_idx" ON "Product"("tagStatus");
CREATE INDEX "Product_tagStatus_category_idx" ON "Product"("tagStatus", "category");
CREATE INDEX "Product_tagStatus_platform_idx" ON "Product"("tagStatus", "platform");
CREATE INDEX "Product_tagStatus_updatedAt_idx" ON "Product"("tagStatus", "updatedAt");
CREATE INDEX "Product_category_priceValue_idx" ON "Product"("category", "priceValue");
CREATE INDEX "Product_brand_category_idx" ON "Product"("brand", "category");
CREATE INDEX "Product_modelLine_idx" ON "Product"("modelLine");

CREATE INDEX "ProductTagAudit_productId_idx" ON "ProductTagAudit"("productId");
CREATE INDEX "ProductTagAudit_importBatchId_idx" ON "ProductTagAudit"("importBatchId");

CREATE INDEX "ProductImageEmbedding_productId_idx" ON "ProductImageEmbedding"("productId");
CREATE INDEX "ProductImageEmbedding_productId_styleId_idx" ON "ProductImageEmbedding"("productId", "styleId");
CREATE INDEX "ProductImageEmbedding_productId_embeddingKind_idx" ON "ProductImageEmbedding"("productId", "embeddingKind");
CREATE INDEX "ProductImageEmbedding_embeddingKind_idx" ON "ProductImageEmbedding"("embeddingKind");
CREATE INDEX "ProductImageEmbedding_embeddingKind_provider_dimension_idx" ON "ProductImageEmbedding"("embeddingKind", "provider", "dimension");
CREATE INDEX "ProductImageEmbedding_embeddingKind_provider_dimension_id_idx" ON "ProductImageEmbedding"("embeddingKind", "provider", "dimension", "id");
CREATE INDEX "ProductImageEmbedding_embeddingKind_provider_dimension_prod_idx" ON "ProductImageEmbedding"("embeddingKind", "provider", "dimension", "productId");
CREATE INDEX "ProductImageEmbedding_provider_idx" ON "ProductImageEmbedding"("provider");

CREATE INDEX "FallbackSnapshot_sessionId_createdAt_idx" ON "FallbackSnapshot"("sessionId", "createdAt");

-- Foreign Keys
ALTER TABLE "ImageAsset" ADD CONSTRAINT "ImageAsset_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WardrobeItem" ADD CONSTRAINT "WardrobeItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WardrobeItem" ADD CONSTRAINT "WardrobeItem_primaryAssetId_fkey" FOREIGN KEY ("primaryAssetId") REFERENCES "ImageAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "QuerySession" ADD CONSTRAINT "QuerySession_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "ImageAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "QuerySession" ADD CONSTRAINT "QuerySession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "QueryImagePreprocessSnapshot" ADD CONSTRAINT "QueryImagePreprocessSnapshot_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "QueryImagePreprocessSnapshot" ADD CONSTRAINT "QueryImagePreprocessSnapshot_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "ImageAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ProductProfileSnapshot" ADD CONSTRAINT "ProductProfileSnapshot_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SessionTurn" ADD CONSTRAINT "SessionTurn_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ConversationMessage" ADD CONSTRAINT "ConversationMessage_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ConversationSummary" ADD CONSTRAINT "ConversationSummary_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserProfileBlock" ADD CONSTRAINT "UserProfileBlock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserProfileIndex" ADD CONSTRAINT "UserProfileIndex_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserProfileIndex" ADD CONSTRAINT "UserProfileIndex_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "UserProfileBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserMemoryProposal" ADD CONSTRAINT "UserMemoryProposal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserMemoryProposal" ADD CONSTRAINT "UserMemoryProposal_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "UserMemoryAuditLog" ADD CONSTRAINT "UserMemoryAuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FilterSnapshot" ADD CONSTRAINT "FilterSnapshot_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CandidateSnapshot" ADD CONSTRAINT "CandidateSnapshot_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CandidateItem" ADD CONSTRAINT "CandidateItem_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "CandidateSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SessionCartItem" ADD CONSTRAINT "SessionCartItem_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SessionCartItem" ADD CONSTRAINT "SessionCartItem_candidateItemId_fkey" FOREIGN KEY ("candidateItemId") REFERENCES "CandidateItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CandidatePaginationCursor" ADD CONSTRAINT "CandidatePaginationCursor_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CandidatePaginationCursor" ADD CONSTRAINT "CandidatePaginationCursor_candidateSnapshotId_fkey" FOREIGN KEY ("candidateSnapshotId") REFERENCES "CandidateSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProductImportChange" ADD CONSTRAINT "ProductImportChange_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ProductImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Product" ADD CONSTRAINT "Product_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ProductImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ProductTagAudit" ADD CONSTRAINT "ProductTagAudit_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ProductTagAudit" ADD CONSTRAINT "ProductTagAudit_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ProductImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ProductImageEmbedding" ADD CONSTRAINT "ProductImageEmbedding_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FallbackSnapshot" ADD CONSTRAINT "FallbackSnapshot_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "QuerySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
