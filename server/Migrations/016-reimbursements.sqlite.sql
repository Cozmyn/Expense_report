CREATE TABLE "EmployeeBankAccounts" (
    "UserId" TEXT NOT NULL PRIMARY KEY,
    "Version" TEXT NOT NULL,
    "Cipher" TEXT NOT NULL,
    "LastFour" TEXT NOT NULL,
    "ChangedBy" TEXT NOT NULL,
    "ChangedAt" TEXT NOT NULL,
    "VerifiedBy" TEXT NULL,
    "VerifiedAt" TEXT NULL
);

CREATE TABLE "PaymentItems" (
    "Id" TEXT NOT NULL PRIMARY KEY,
    "ReportId" TEXT NOT NULL,
    "PostingBatchId" TEXT NOT NULL,
    "Revision" INTEGER NOT NULL,
    "EmployeeId" TEXT NOT NULL,
    "AccountVersion" TEXT NOT NULL,
    "BankCipher" TEXT NOT NULL,
    "LastFour" TEXT NOT NULL,
    "LotId" TEXT NOT NULL,
    "Sequence" INTEGER NOT NULL,
    "AmountMinor" INTEGER NOT NULL,
    "ReportNumber" TEXT NOT NULL,
    "EmployeeName" TEXT NOT NULL,
    "State" TEXT NOT NULL,
    "CreatedBy" TEXT NOT NULL,
    "CreatedAt" TEXT NOT NULL,
    "UpdatedAt" TEXT NOT NULL,
    "ApprovedBy" TEXT NULL,
    "BankFormat" TEXT NULL,
    "FileHash" TEXT NULL,
    "FileCipher" TEXT NULL,
    "ImportReference" TEXT NULL,
    "BankReference" TEXT NULL,
    CONSTRAINT "CK_PaymentItems_Positive" CHECK ("AmountMinor" > 0),
    CONSTRAINT "CK_PaymentItems_State" CHECK ("State" IN ('Prepared','Exported','Submitted','Paid','Rejected','Cancelled'))
);

CREATE UNIQUE INDEX "IX_PaymentItems_ReportId" ON "PaymentItems" ("ReportId") WHERE "State" <> 'Cancelled';
CREATE UNIQUE INDEX "IX_PaymentItems_LotId_Sequence" ON "PaymentItems" ("LotId", "Sequence");
