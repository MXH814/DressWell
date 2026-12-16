BEGIN;
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "role" TEXT NOT NULL DEFAULT 'member';

-- AlterTable
ALTER TABLE "WardrobeItem" ADD COLUMN     "measurements" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "wearability" TEXT NOT NULL DEFAULT 'wearable';

-- CreateTable
CREATE TABLE "WriteReceipt" (
    "userId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "key" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WriteReceipt_pkey" PRIMARY KEY ("userId","operation","key")
);

-- CreateTable
CREATE TABLE "CatalogProduct" (
    "id" TEXT NOT NULL,
    "brand" TEXT,
    "styleCode" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,

    CONSTRAINT "CatalogProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductVariant" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "size" TEXT NOT NULL,
    "measurements" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseCandidate" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "screenshotAssetId" TEXT,
    "variantId" TEXT,
    "spec" JSONB,
    "state" TEXT NOT NULL DEFAULT 'saved_candidate',
    "linkedWardrobeItemId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "PurchaseCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Outfit" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "occasion" TEXT NOT NULL,
    "manualConditions" TEXT[],
    "version" INTEGER NOT NULL DEFAULT 1,
    "savedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Outfit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutfitSlot" (
    "userId" TEXT NOT NULL,
    "outfitId" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "ordinal" SMALLINT NOT NULL CHECK ("ordinal" BETWEEN 0 AND 5),
    "locked" BOOLEAN NOT NULL,
    "itemId" TEXT,
    "candidateId" TEXT,
    "snapshot" JSONB NOT NULL,
    "assetId" TEXT,

    CONSTRAINT "OutfitSlot_pkey" PRIMARY KEY ("outfitId","position")
);

-- CreateTable
CREATE TABLE "TryOnFeedback" (
    "id" TEXT NOT NULL,
    "outfitId" TEXT NOT NULL,
    "outfitVersion" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TryOnFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceQuote" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "platform" TEXT NOT NULL,
    "shopName" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "listPriceMinor" BIGINT,
    "shippingMinor" BIGINT,
    "couponMinor" BIGINT,
    "couponCondition" TEXT,
    "inventory" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "evidence" TEXT NOT NULL,
    "verifiedAt" TIMESTAMPTZ(6),
    "validUntil" TIMESTAMPTZ(6),

    CONSTRAINT "PriceQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CouponEligibility" (
    "quoteId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "eligible" BOOLEAN NOT NULL,
    "validUntil" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "CouponEligibility_pkey" PRIMARY KEY ("quoteId","userId")
);

-- CreateTable
CREATE TABLE "QuoteStatusChange" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "changedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuoteStatusChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Product_platform_externalId_key" ON "Product"("platform", "externalId");

-- CreateIndex
CREATE INDEX "WriteReceipt_createdAt_idx" ON "WriteReceipt"("createdAt");

-- CreateIndex
CREATE INDEX "CatalogProduct_styleCode_brand_idx" ON "CatalogProduct"("styleCode", "brand");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_productId_color_size_key" ON "ProductVariant"("productId", "color", "size");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_productId_id_key" ON "ProductVariant"("productId", "id");

-- CreateIndex
CREATE INDEX "PurchaseCandidate_userId_state_createdAt_idx" ON "PurchaseCandidate"("userId", "state", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseCandidate_userId_id_key" ON "PurchaseCandidate"("userId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseCandidate_userId_linkedWardrobeItemId_key" ON "PurchaseCandidate"("userId", "linkedWardrobeItemId");

-- CreateIndex
CREATE INDEX "Outfit_userId_savedAt_id_idx" ON "Outfit"("userId", "savedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Outfit_userId_id_key" ON "Outfit"("userId", "id");

-- CreateIndex
CREATE INDEX "TryOnFeedback_outfitId_createdAt_idx" ON "TryOnFeedback"("outfitId", "createdAt");

-- CreateIndex
CREATE INDEX "PriceQuote_productId_evidence_idx" ON "PriceQuote"("productId", "evidence");

-- CreateIndex
CREATE UNIQUE INDEX "QuoteStatusChange_quoteId_key" ON "QuoteStatusChange"("quoteId");

-- CreateIndex
CREATE INDEX "WardrobeItem_userId_status_wearability_category_idx" ON "WardrobeItem"("userId", "status", "wearability", "category");

-- CreateIndex
CREATE UNIQUE INDEX "WardrobeItem_userId_id_key" ON "WardrobeItem"("userId", "id");

-- AddForeignKey
ALTER TABLE "WriteReceipt" ADD CONSTRAINT "WriteReceipt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "CatalogProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCandidate" ADD CONSTRAINT "PurchaseCandidate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCandidate" ADD CONSTRAINT "PurchaseCandidate_screenshotAssetId_fkey" FOREIGN KEY ("screenshotAssetId") REFERENCES "ImageAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCandidate" ADD CONSTRAINT "PurchaseCandidate_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCandidate" ADD CONSTRAINT "PurchaseCandidate_userId_linkedWardrobeItemId_fkey" FOREIGN KEY ("userId", "linkedWardrobeItemId") REFERENCES "WardrobeItem"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Outfit" ADD CONSTRAINT "Outfit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutfitSlot" ADD CONSTRAINT "OutfitSlot_userId_outfitId_fkey" FOREIGN KEY ("userId", "outfitId") REFERENCES "Outfit"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutfitSlot" ADD CONSTRAINT "OutfitSlot_userId_itemId_fkey" FOREIGN KEY ("userId", "itemId") REFERENCES "WardrobeItem"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutfitSlot" ADD CONSTRAINT "OutfitSlot_userId_candidateId_fkey" FOREIGN KEY ("userId", "candidateId") REFERENCES "PurchaseCandidate"("userId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TryOnFeedback" ADD CONSTRAINT "TryOnFeedback_outfitId_fkey" FOREIGN KEY ("outfitId") REFERENCES "Outfit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceQuote" ADD CONSTRAINT "PriceQuote_productId_fkey" FOREIGN KEY ("productId") REFERENCES "CatalogProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceQuote" ADD CONSTRAINT "PriceQuote_productId_variantId_fkey" FOREIGN KEY ("productId", "variantId") REFERENCES "ProductVariant"("productId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponEligibility" ADD CONSTRAINT "CouponEligibility_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "PriceQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponEligibility" ADD CONSTRAINT "CouponEligibility_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteStatusChange" ADD CONSTRAINT "QuoteStatusChange_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "PriceQuote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteStatusChange" ADD CONSTRAINT "QuoteStatusChange_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce invariants for every writer, including maintenance imports.
ALTER TABLE "User" ADD CONSTRAINT "User_role" CHECK (role IN ('member','quote_maintainer'));
ALTER TABLE "WardrobeItem" ADD CONSTRAINT "WardrobeItem_wearability"
    CHECK (wearability IN ('wearable','unavailable','returned'));
ALTER TABLE "PurchaseCandidate"
    ADD CONSTRAINT "candidate_source" CHECK ("sourceUrl" IS NOT NULL OR "screenshotAssetId" IS NOT NULL),
    ADD CONSTRAINT "candidate_state" CHECK (
      (state IN ('saved_candidate','pending_delivery') AND "linkedWardrobeItemId" IS NULL) OR
      (state = 'kept' AND "linkedWardrobeItemId" IS NOT NULL) OR state = 'returned'
    );
ALTER TABLE "OutfitSlot" ADD CONSTRAINT "slot_source" CHECK (num_nonnulls("itemId","candidateId") = 1);
ALTER TABLE "PriceQuote"
    ADD CONSTRAINT "quote_amounts" CHECK (
      "listPriceMinor" BETWEEN 0 AND 9007199254740991 AND
      "shippingMinor" BETWEEN 0 AND 9007199254740991 AND
      "couponMinor" BETWEEN 0 AND 9007199254740991
    ),
    ADD CONSTRAINT "quote_status" CHECK (status IN ('active','invalid')),
    ADD CONSTRAINT "quote_inventory" CHECK (inventory IN ('in_stock','out_of_stock','unknown')),
    ADD CONSTRAINT "quote_evidence" CHECK (evidence IN ('verified','historical','simulated')),
    ADD CONSTRAINT "quote_platform" CHECK (platform ~ '^[a-z][a-z0-9_-]*$');

-- Only the server may read or write these tables. Never expose write receipts or
-- private joins through PostgREST's default grants.
ALTER TABLE "WriteReceipt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CatalogProduct" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductVariant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseCandidate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Outfit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OutfitSlot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TryOnFeedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PriceQuote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CouponEligibility" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "QuoteStatusChange" ENABLE ROW LEVEL SECURITY;
COMMIT;
