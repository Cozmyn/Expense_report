ALTER TABLE "Reports" ADD COLUMN "ApprovalOverrideManagerId" TEXT NULL;
ALTER TABLE "Lines" ADD COLUMN "ApprovalManagerId" TEXT NULL;
ALTER TABLE "Decisions" ADD COLUMN "ApprovalManagerId" TEXT NULL;
