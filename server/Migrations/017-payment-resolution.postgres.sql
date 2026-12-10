ALTER TABLE "PaymentItems" DROP CONSTRAINT "CK_PaymentItems_State";
ALTER TABLE "PaymentItems" ADD CONSTRAINT "CK_PaymentItems_State" CHECK ("State" IN ('Prepared','Exported','Submitted','Paid','Rejected','Cancelled','RetryRequested','Released'));
DROP INDEX "IX_PaymentItems_ReportId";
CREATE UNIQUE INDEX "IX_PaymentItems_ReportId" ON "PaymentItems" ("ReportId") WHERE "State" NOT IN ('Cancelled','Released');
