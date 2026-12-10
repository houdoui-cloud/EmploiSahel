-- AlterTable
ALTER TABLE "Job" ADD COLUMN "source" TEXT,
ADD COLUMN "sourceKey" TEXT,
ADD COLUMN "sourceUrl" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Job_sourceKey_key" ON "Job"("sourceKey");
