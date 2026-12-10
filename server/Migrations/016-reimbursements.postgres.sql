CREATE TABLE "EmployeeBankAccounts" (
    "UserId" text NOT NULL PRIMARY KEY,
    "Version" uuid NOT NULL,
    "Cipher" text NOT NULL,
    "LastFour" text NOT NULL,
    "ChangedBy" text NOT NULL,
    "ChangedAt" timestamp with time zone NOT NULL,
    "VerifiedBy" text NULL,
    "VerifiedAt" timestamp with time zone NULL
);

CREATE TABLE "PaymentItems" (
    "Id" uuid NOT NULL PRIMARY KEY,
    "ReportId" uuid NOT NULL,
    "PostingBatchId" uuid NOT NULL,
    "Revision" integer NOT NULL,
    "EmployeeId" text NOT NULL,
    "AccountVersion" uuid NOT NULL,
    "BankCipher" text NOT NULL,
    "LastFour" text NOT NULL,
    "LotId" uuid NOT NULL,
    "Sequence" integer NOT NULL,
    "AmountMinor" bigint NOT NULL,
    "ReportNumber" text NOT NULL,
    "EmployeeName" text NOT NULL,
    "State" text NOT NULL,
    "CreatedBy" text NOT NULL,
    "CreatedAt" timestamp with time zone NOT NULL,
    "UpdatedAt" timestamp with time zone NOT NULL,
    "ApprovedBy" text NULL,
    "BankFormat" text NULL,
    "FileHash" text NULL,
    "FileCipher" text NULL,
    "ImportReference" text NULL,
    "BankReference" text NULL,
    CONSTRAINT "CK_PaymentItems_Positive" CHECK ("AmountMinor" > 0),
    CONSTRAINT "CK_PaymentItems_State" CHECK ("State" IN ('Prepared','Exported','Submitted','Paid','Rejected','Cancelled'))
);

CREATE UNIQUE INDEX "IX_PaymentItems_ReportId" ON "PaymentItems" ("ReportId") WHERE "State" <> 'Cancelled';
CREATE UNIQUE INDEX "IX_PaymentItems_LotId_Sequence" ON "PaymentItems" ("LotId", "Sequence");
