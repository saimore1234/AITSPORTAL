-- Service billing and payment. References the EXISTING SAP A/R Invoice and Incoming Payment (no parallel invoice master, no separate numbering).
-- Apply to the portal database after 067. Idempotent. Rollback: 068_ServiceBilling_Rollback.sql.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID('dbo.SvcBillingSettings') IS NULL
CREATE TABLE dbo.SvcBillingSettings(
    Company nvarchar(64) NOT NULL PRIMARY KEY,
    Mode varchar(12) NOT NULL CONSTRAINT DF_SvcBillSet_Mode DEFAULT 'Live',     -- Live (SAP) | Test (simulated, never reaches SAP)
    Enabled bit NOT NULL CONSTRAINT DF_SvcBillSet_En DEFAULT 0,                  -- off until an administrator switches billing on
    Currency varchar(3) NOT NULL CONSTRAINT DF_SvcBillSet_Cur DEFAULT 'INR',
    DefaultTaxPercent decimal(5,2) NULL,                                         -- used only when an item has no tax percent; NULL = flag for review
    DefaultTaxCode nvarchar(8) NULL,
    VisitChargeItemCode nvarchar(50) NULL, VisitCharge decimal(19,2) NULL,       -- corrective visits; NULL = no visiting charge configured
    LabourItemCode nvarchar(50) NULL, LabourRatePerHour decimal(19,2) NULL,
    ServiceItemCode nvarchar(50) NULL,                                           -- SAP item used for the service-charge line when the machine's own item has none
    SpareItemCode nvarchar(50) NULL,                                             -- SAP item that carries spares fitted from portal stock (they have no SAP item of their own)
    Warehouse varchar(8) NULL,
    PaymentModes nvarchar(120) NOT NULL CONSTRAINT DF_SvcBillSet_Modes DEFAULT 'Test',   -- Gateway,UpiQr,Cash,Credit,Test
    UpiVpa nvarchar(80) NULL, UpiPayee nvarchar(80) NULL,                        -- company merchant UPI: configured here, never hard-coded
    PaymentLinkBase nvarchar(300) NULL,
    PaymentLinkHours int NOT NULL CONSTRAINT DF_SvcBillSet_Hrs DEFAULT 48,
    UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL);

IF OBJECT_ID('dbo.SvcBillingSettings') IS NOT NULL AND COL_LENGTH('dbo.SvcBillingSettings','SpareItemCode') IS NULL ALTER TABLE dbo.SvcBillingSettings ADD SpareItemCode nvarchar(50) NULL;

IF OBJECT_ID('dbo.SvcBilling') IS NULL
CREATE TABLE dbo.SvcBilling(
    Company nvarchar(64) NOT NULL, VisitId int NOT NULL,
    Status varchar(24) NOT NULL,        -- Estimated | ReviewRequired | NoPaymentRequired | InvoicePending | PendingApproval | Invoiced | Failed
    Subtotal decimal(19,2) NOT NULL CONSTRAINT DF_SvcBill_Sub DEFAULT 0,
    Discount decimal(19,2) NOT NULL CONSTRAINT DF_SvcBill_Dis DEFAULT 0,
    Tax decimal(19,2) NOT NULL CONSTRAINT DF_SvcBill_Tax DEFAULT 0,
    Total decimal(19,2) NOT NULL CONSTRAINT DF_SvcBill_Tot DEFAULT 0,
    Covered decimal(19,2) NOT NULL CONSTRAINT DF_SvcBill_Cov DEFAULT 0,          -- value waived by AMC / warranty
    Currency varchar(3) NOT NULL CONSTRAINT DF_SvcBill_Cur DEFAULT 'INR',
    ReviewReason nvarchar(400) NULL, LastError nvarchar(400) NULL, Attempts int NOT NULL CONSTRAINT DF_SvcBill_Att DEFAULT 0,
    InvoiceKey varchar(80) NULL,        -- idempotency key handed to the existing document service: one billing event, one invoice
    InvoiceDraft nvarchar(max) NULL,    -- the exact payload prepared for the existing A/R Invoice service (for controlled retry)
    InvoiceMode varchar(12) NULL,       -- Live | Test
    SapDocEntry int NULL, SapDocNum int NULL, InvoiceRef nvarchar(40) NULL, InvoiceDate date NULL, InvoiceTotal decimal(19,2) NULL,
    AmountReceived decimal(19,2) NOT NULL CONSTRAINT DF_SvcBill_Rec DEFAULT 0,
    PaymentStatus varchar(20) NOT NULL CONSTRAINT DF_SvcBill_Pay DEFAULT 'None', -- None | Unpaid | PartlyPaid | AwaitingVerification | Paid
    CalculatedAt datetime2 NOT NULL CONSTRAINT DF_SvcBill_Calc DEFAULT SYSUTCDATETIME(),
    InvoicedAt datetime2 NULL, ClosedBilling bit NOT NULL CONSTRAINT DF_SvcBill_Cl DEFAULT 0,
    Version int NOT NULL CONSTRAINT DF_SvcBill_Ver DEFAULT 1,
    CONSTRAINT PK_SvcBilling PRIMARY KEY(Company,VisitId));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcBilling_InvoiceKey')
    CREATE UNIQUE INDEX UX_SvcBilling_InvoiceKey ON dbo.SvcBilling(Company,InvoiceKey) WHERE InvoiceKey IS NOT NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcBilling_Invoice')
    CREATE INDEX IX_SvcBilling_Invoice ON dbo.SvcBilling(Company,SapDocEntry) WHERE SapDocEntry IS NOT NULL;

IF OBJECT_ID('dbo.SvcBillingLines') IS NULL
CREATE TABLE dbo.SvcBillingLines(
    Id bigint IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, VisitId int NOT NULL, AssetId int NULL,
    Kind varchar(12) NOT NULL,          -- Service | Labour | Visit | Part | Consumable | Additional
    PartId bigint NULL, ItemId int NULL, ItemCode nvarchar(50) NULL, SapItemCode nvarchar(50) NULL, Description nvarchar(200) NOT NULL,
    Quantity decimal(19,4) NOT NULL, UnitPrice decimal(19,4) NULL, DiscountPercent decimal(5,2) NOT NULL DEFAULT 0, TaxPercent decimal(5,2) NULL,
    Amount decimal(19,2) NOT NULL, TaxAmount decimal(19,2) NOT NULL DEFAULT 0,
    Covered bit NOT NULL DEFAULT 0, Coverage varchar(12) NOT NULL DEFAULT 'Chargeable', CoverageNote nvarchar(200) NULL,
    Problem nvarchar(200) NULL);        -- why the line could not be priced (feeds billing review)
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcBillingLines_Visit')
    CREATE INDEX IX_SvcBillingLines_Visit ON dbo.SvcBillingLines(Company,VisitId);

IF OBJECT_ID('dbo.SvcPaymentRequests') IS NULL
CREATE TABLE dbo.SvcPaymentRequests(
    Id bigint IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, VisitId int NOT NULL,
    Token char(32) NOT NULL, Mode varchar(12) NOT NULL, Amount decimal(19,2) NOT NULL, Currency varchar(3) NOT NULL,
    InvoiceRef nvarchar(40) NOT NULL, Status varchar(14) NOT NULL,   -- Created | Sent | Paid | Failed | Expired | Cancelled
    Link nvarchar(400) NULL, UpiUri nvarchar(500) NULL, MessageId bigint NULL,
    CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), ExpiresAt datetime2 NOT NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcPaymentRequests_Token')
    CREATE UNIQUE INDEX UX_SvcPaymentRequests_Token ON dbo.SvcPaymentRequests(Token);

IF OBJECT_ID('dbo.SvcPayments') IS NULL
CREATE TABLE dbo.SvcPayments(
    Id bigint IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, VisitId int NOT NULL, RequestId bigint NULL,
    Provider varchar(12) NOT NULL, TxnId nvarchar(80) NOT NULL, Amount decimal(19,2) NOT NULL, Currency varchar(3) NOT NULL,
    Status varchar(24) NOT NULL,        -- Verified | AwaitingVerification | Rejected
    VerifiedBy nvarchar(128) NULL, VerifiedAt datetime2 NULL,
    IncomingPaymentRef nvarchar(40) NULL, IncomingPaymentDocEntry int NULL,  -- the existing Incoming Payment; NULL until it is posted
    ReceiptNo nvarchar(30) NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcPayments_Txn')
    CREATE UNIQUE INDEX UX_SvcPayments_Txn ON dbo.SvcPayments(Company,Provider,TxnId);   -- a gateway transaction is processed once

IF OBJECT_ID('dbo.SvcBillingAudit') IS NULL
CREATE TABLE dbo.SvcBillingAudit(
    Id bigint IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, VisitId int NOT NULL, Event nvarchar(40) NOT NULL,
    Actor nvarchar(128) NOT NULL, Details nvarchar(600) NULL, At datetime2 NOT NULL DEFAULT SYSUTCDATETIME());

IF OBJECT_ID('dbo.SvcMessages') IS NOT NULL AND COL_LENGTH('dbo.SvcMessages','PaymentRequestId') IS NULL
    ALTER TABLE dbo.SvcMessages ADD PaymentRequestId bigint NULL;

COMMIT;
