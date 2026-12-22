-- 063 CRM: accounts (a local reference to a SAP Business Partner or a prospect), contacts, campaigns, leads, opportunities with stages and history,
-- activities / follow-ups, notes and quotations. Comments, files, approvals, notifications and the activity log are the shared Wf* tables of 061.
-- PORTAL database only. SAP master data is never copied or written: an account stores only the SAP CardCode it points at. Idempotent.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- needs 061 (WfCounters) and 062 (Projects) applied first

-- a CRM account is either linked to a SAP Business Partner (CardCode) or a local prospect with no CardCode yet; one account per CardCode
IF OBJECT_ID('dbo.CrmAccounts','U') IS NULL
CREATE TABLE dbo.CrmAccounts(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, AccountNo varchar(30) NOT NULL, CardCode nvarchar(50) NULL, Name nvarchar(200) NOT NULL,
 Industry nvarchar(80) NULL, Territory nvarchar(80) NULL, Website nvarchar(200) NULL, Email nvarchar(200) NULL, Phone nvarchar(40) NULL,
 Address nvarchar(300) NULL, City nvarchar(80) NULL, State nvarchar(80) NULL, Country nvarchar(80) NULL, Pincode nvarchar(15) NULL,
 SalespersonUser nvarchar(128) NULL, Status varchar(10) NOT NULL CONSTRAINT DF_CrmAccounts_S DEFAULT 'Active' CONSTRAINT CK_CrmAccounts_S CHECK(Status IN('Active','Inactive')),
 Active bit NOT NULL CONSTRAINT DF_CrmAccounts_A DEFAULT 1, Version int NOT NULL CONSTRAINT DF_CrmAccounts_V DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_CrmAccounts_C DEFAULT SYSUTCDATETIME(), UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_CrmAccounts_No UNIQUE(Company,AccountNo));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_CrmAccounts_Card') CREATE UNIQUE INDEX UX_CrmAccounts_Card ON dbo.CrmAccounts(Company,CardCode) WHERE CardCode IS NOT NULL AND Active=1;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_CrmAccounts_Name') CREATE INDEX IX_CrmAccounts_Name ON dbo.CrmAccounts(Company,Name);

IF OBJECT_ID('dbo.CrmContacts','U') IS NULL
CREATE TABLE dbo.CrmContacts(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, ContactNo varchar(30) NOT NULL, AccountId int NULL REFERENCES dbo.CrmAccounts(Id),
 FirstName nvarchar(80) NOT NULL, LastName nvarchar(80) NULL, ContactName nvarchar(170) NOT NULL, Designation nvarchar(80) NULL, Department nvarchar(80) NULL,
 Email nvarchar(200) NULL, Mobile nvarchar(30) NULL, AltNumber nvarchar(30) NULL, WhatsApp nvarchar(30) NULL, Address nvarchar(300) NULL,
 IsDecisionMaker bit NOT NULL CONSTRAINT DF_CrmContacts_DM DEFAULT 0, IsPrimary bit NOT NULL CONSTRAINT DF_CrmContacts_P DEFAULT 0, Notes nvarchar(1000) NULL,
 Status varchar(10) NOT NULL CONSTRAINT DF_CrmContacts_S DEFAULT 'Active' CONSTRAINT CK_CrmContacts_S CHECK(Status IN('Active','Inactive')),
 Active bit NOT NULL CONSTRAINT DF_CrmContacts_A DEFAULT 1, Version int NOT NULL CONSTRAINT DF_CrmContacts_V DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_CrmContacts_C DEFAULT SYSUTCDATETIME(), UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_CrmContacts_No UNIQUE(Company,ContactNo));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_CrmContacts_Account') CREATE INDEX IX_CrmContacts_Account ON dbo.CrmContacts(Company,AccountId,Active);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_CrmContacts_Mobile') CREATE INDEX IX_CrmContacts_Mobile ON dbo.CrmContacts(Company,Mobile);

IF OBJECT_ID('dbo.CrmCampaigns','U') IS NULL
CREATE TABLE dbo.CrmCampaigns(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, CampaignNo varchar(30) NOT NULL, Name nvarchar(150) NOT NULL, CampaignType nvarchar(40) NULL,
 StartDate date NULL, EndDate date NULL, Budget decimal(19,2) NOT NULL CONSTRAINT DF_CrmCampaigns_B DEFAULT 0, ExpectedRevenue decimal(19,2) NOT NULL CONSTRAINT DF_CrmCampaigns_ER DEFAULT 0,
 ActualCost decimal(19,2) NOT NULL CONSTRAINT DF_CrmCampaigns_AC DEFAULT 0, TargetAudience nvarchar(300) NULL, Description nvarchar(1000) NULL, OwnerUser nvarchar(128) NULL,
 Status varchar(10) NOT NULL CONSTRAINT DF_CrmCampaigns_S DEFAULT 'Planned' CONSTRAINT CK_CrmCampaigns_S CHECK(Status IN('Planned','Active','Completed','Cancelled')),
 Active bit NOT NULL CONSTRAINT DF_CrmCampaigns_A DEFAULT 1, Version int NOT NULL CONSTRAINT DF_CrmCampaigns_V DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_CrmCampaigns_C DEFAULT SYSUTCDATETIME(), UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_CrmCampaigns_No UNIQUE(Company,CampaignNo), CONSTRAINT CK_CrmCampaigns_Dates CHECK(EndDate IS NULL OR StartDate IS NULL OR EndDate>=StartDate));

IF OBJECT_ID('dbo.CrmLeads','U') IS NULL
CREATE TABLE dbo.CrmLeads(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, LeadNo varchar(30) NOT NULL, LeadName nvarchar(200) NOT NULL, CompanyName nvarchar(200) NULL,
 LeadType nvarchar(40) NULL, LeadSource nvarchar(60) NULL,
 Status varchar(12) NOT NULL CONSTRAINT DF_CrmLeads_S DEFAULT 'New' CONSTRAINT CK_CrmLeads_S CHECK(Status IN('New','Contacted','Qualified','Unqualified','Nurturing','Converted','Lost')),
 Industry nvarchar(80) NULL, BusinessType nvarchar(80) NULL, Website nvarchar(200) NULL,
 ContactPerson nvarchar(120) NULL, Designation nvarchar(80) NULL, Email nvarchar(200) NULL, Mobile nvarchar(30) NULL, AltNumber nvarchar(30) NULL, WhatsApp nvarchar(30) NULL,
 Address nvarchar(300) NULL, City nvarchar(80) NULL, State nvarchar(80) NULL, Country nvarchar(80) NULL, Pincode nvarchar(15) NULL,
 SalespersonUser nvarchar(128) NULL, SalesTeam nvarchar(80) NULL, Territory nvarchar(80) NULL, ExpectedRevenue decimal(19,2) NOT NULL CONSTRAINT DF_CrmLeads_ER DEFAULT 0,
 ExpectedClosing date NULL, Probability tinyint NOT NULL CONSTRAINT DF_CrmLeads_Pr DEFAULT 10 CONSTRAINT CK_CrmLeads_Pr CHECK(Probability BETWEEN 0 AND 100),
 Priority varchar(10) NOT NULL CONSTRAINT DF_CrmLeads_P DEFAULT 'Normal' CONSTRAINT CK_CrmLeads_P CHECK(Priority IN('Low','Normal','High','Urgent')),
 Interest nvarchar(300) NULL, Competitor nvarchar(120) NULL, Remarks nvarchar(1000) NULL, CampaignId int NULL REFERENCES dbo.CrmCampaigns(Id),
 LastContacted datetime2 NULL, NextFollowUp datetime2 NULL, LeadScore tinyint NOT NULL CONSTRAINT DF_CrmLeads_Sc DEFAULT 0,
 ConvertedAt datetime2 NULL, ConvertedBy nvarchar(128) NULL, AccountId int NULL REFERENCES dbo.CrmAccounts(Id), ContactId int NULL REFERENCES dbo.CrmContacts(Id), OpportunityId int NULL,
 LostReason nvarchar(300) NULL, Active bit NOT NULL CONSTRAINT DF_CrmLeads_A DEFAULT 1, Version int NOT NULL CONSTRAINT DF_CrmLeads_V DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_CrmLeads_C DEFAULT SYSUTCDATETIME(), UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_CrmLeads_No UNIQUE(Company,LeadNo));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_CrmLeads_List') CREATE INDEX IX_CrmLeads_List ON dbo.CrmLeads(Company,Active,Status,CreatedAt);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_CrmLeads_Mobile') CREATE INDEX IX_CrmLeads_Mobile ON dbo.CrmLeads(Company,Mobile);

-- configurable sales stages with their default probability; Won / Lost close the opportunity
IF OBJECT_ID('dbo.CrmOpportunityStages','U') IS NULL
CREATE TABLE dbo.CrmOpportunityStages(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, Name nvarchar(40) NOT NULL, Probability tinyint NOT NULL CONSTRAINT CK_CrmStages_P CHECK(Probability BETWEEN 0 AND 100),
 SortOrder int NOT NULL, Color varchar(9) NOT NULL, IsWon bit NOT NULL CONSTRAINT DF_CrmStages_W DEFAULT 0, IsLost bit NOT NULL CONSTRAINT DF_CrmStages_L DEFAULT 0,
 Active bit NOT NULL CONSTRAINT DF_CrmStages_A DEFAULT 1, CONSTRAINT UQ_CrmStages UNIQUE(Company,Name), CONSTRAINT CK_CrmStages_WL CHECK(NOT(IsWon=1 AND IsLost=1)));

IF OBJECT_ID('dbo.CrmOpportunities','U') IS NULL
CREATE TABLE dbo.CrmOpportunities(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, OpportunityNo varchar(30) NOT NULL, Name nvarchar(200) NOT NULL, AccountId int NOT NULL REFERENCES dbo.CrmAccounts(Id),
 ContactId int NULL REFERENCES dbo.CrmContacts(Id), LeadId int NULL REFERENCES dbo.CrmLeads(Id), CampaignId int NULL REFERENCES dbo.CrmCampaigns(Id),
 SalespersonUser nvarchar(128) NULL, SalesTeam nvarchar(80) NULL, Territory nvarchar(80) NULL, OpportunityType nvarchar(40) NULL, Source nvarchar(60) NULL, Industry nvarchar(80) NULL,
 ExpectedRevenue decimal(19,2) NOT NULL CONSTRAINT DF_CrmOpps_ER DEFAULT 0, Currency char(3) NOT NULL CONSTRAINT DF_CrmOpps_Cur DEFAULT 'INR',
 StageId int NOT NULL REFERENCES dbo.CrmOpportunityStages(Id), Probability tinyint NOT NULL CONSTRAINT CK_CrmOpps_Pr CHECK(Probability BETWEEN 0 AND 100),
 WeightedRevenue AS CAST(ExpectedRevenue*Probability/100.0 AS decimal(19,2)) PERSISTED,
 ExpectedClosing date NULL, Competitor nvarchar(120) NULL, Products nvarchar(500) NULL, Remarks nvarchar(1000) NULL,
 Priority varchar(10) NOT NULL CONSTRAINT DF_CrmOpps_P DEFAULT 'Normal' CONSTRAINT CK_CrmOpps_P CHECK(Priority IN('Low','Normal','High','Urgent')),
 Status varchar(8) NOT NULL CONSTRAINT DF_CrmOpps_S DEFAULT 'Open' CONSTRAINT CK_CrmOpps_S CHECK(Status IN('Open','Won','Lost')), ClosedAt datetime2 NULL, ClosedReason nvarchar(300) NULL,
 Active bit NOT NULL CONSTRAINT DF_CrmOpps_A DEFAULT 1, Version int NOT NULL CONSTRAINT DF_CrmOpps_V DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_CrmOpps_C DEFAULT SYSUTCDATETIME(), UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_CrmOpps_No UNIQUE(Company,OpportunityNo));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_CrmOpps_List') CREATE INDEX IX_CrmOpps_List ON dbo.CrmOpportunities(Company,Active,Status,StageId);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_CrmOpps_Account') CREATE INDEX IX_CrmOpps_Account ON dbo.CrmOpportunities(Company,AccountId);

IF OBJECT_ID('dbo.CrmOpportunityHistory','U') IS NULL
CREATE TABLE dbo.CrmOpportunityHistory(
 Id int IDENTITY PRIMARY KEY, OpportunityId int NOT NULL REFERENCES dbo.CrmOpportunities(Id), FromStage nvarchar(40) NULL, ToStage nvarchar(40) NOT NULL,
 Probability tinyint NOT NULL, ExpectedRevenue decimal(19,2) NOT NULL, Reason nvarchar(300) NULL, ChangedBy nvarchar(128) NOT NULL, ChangedAt datetime2 NOT NULL CONSTRAINT DF_CrmOppHist_At DEFAULT SYSUTCDATETIME());

IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_CrmLeads_Opp') ALTER TABLE dbo.CrmLeads ADD CONSTRAINT FK_CrmLeads_Opp FOREIGN KEY(OpportunityId) REFERENCES dbo.CrmOpportunities(Id);
IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_PrjProjects_Account') ALTER TABLE dbo.PrjProjects ADD CONSTRAINT FK_PrjProjects_Account FOREIGN KEY(CrmAccountId) REFERENCES dbo.CrmAccounts(Id);
IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_PrjProjects_Opp') ALTER TABLE dbo.PrjProjects ADD CONSTRAINT FK_PrjProjects_Opp FOREIGN KEY(CrmOpportunityId) REFERENCES dbo.CrmOpportunities(Id);

-- activities and follow-ups share one table: a follow-up is an activity of type 'Follow-up' (or any pending activity with a due date)
IF OBJECT_ID('dbo.CrmActivities','U') IS NULL
CREATE TABLE dbo.CrmActivities(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, ActivityNo varchar(30) NOT NULL,
 ActivityType varchar(12) NOT NULL CONSTRAINT CK_CrmActivities_T CHECK(ActivityType IN('Phone Call','Email','Meeting','WhatsApp','Demo','Site Visit','Task','Follow-up')),
 Subject nvarchar(200) NOT NULL, Description nvarchar(2000) NULL, LeadId int NULL REFERENCES dbo.CrmLeads(Id), ContactId int NULL REFERENCES dbo.CrmContacts(Id),
 AccountId int NULL REFERENCES dbo.CrmAccounts(Id), OpportunityId int NULL REFERENCES dbo.CrmOpportunities(Id), AssignedTo nvarchar(128) NOT NULL,
 StartDate datetime2 NULL, DueDate datetime2 NOT NULL, CompletedAt datetime2 NULL,
 Status varchar(10) NOT NULL CONSTRAINT DF_CrmActivities_S DEFAULT 'Planned' CONSTRAINT CK_CrmActivities_S CHECK(Status IN('Planned','Completed','Cancelled')),
 Priority varchar(10) NOT NULL CONSTRAINT DF_CrmActivities_P DEFAULT 'Normal' CONSTRAINT CK_CrmActivities_P CHECK(Priority IN('Low','Normal','High','Urgent')),
 Outcome nvarchar(300) NULL, NextAction nvarchar(300) NULL, Remarks nvarchar(500) NULL, Active bit NOT NULL CONSTRAINT DF_CrmActivities_A DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_CrmActivities_C DEFAULT SYSUTCDATETIME(), UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_CrmActivities_No UNIQUE(Company,ActivityNo));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_CrmActivities_Due') CREATE INDEX IX_CrmActivities_Due ON dbo.CrmActivities(Company,Active,Status,DueDate);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_CrmActivities_Assigned') CREATE INDEX IX_CrmActivities_Assigned ON dbo.CrmActivities(Company,AssignedTo,Status,DueDate);

IF OBJECT_ID('dbo.CrmNotes','U') IS NULL
CREATE TABLE dbo.CrmNotes(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, EntityType varchar(20) NOT NULL CONSTRAINT CK_CrmNotes_T CHECK(EntityType IN('Lead','Contact','Account','Opportunity')),
 EntityId int NOT NULL, Body nvarchar(2000) NOT NULL, CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_CrmNotes_At DEFAULT SYSUTCDATETIME(),
 Active bit NOT NULL CONSTRAINT DF_CrmNotes_A DEFAULT 1);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_CrmNotes_Entity') CREATE INDEX IX_CrmNotes_Entity ON dbo.CrmNotes(Company,EntityType,EntityId,Id);

-- local quotation drafts. A quotation that already exists in SAP is linked (SapDocEntry / SapDocNum), never recreated; posting to SAP stays off.
IF OBJECT_ID('dbo.CrmQuotations','U') IS NULL
CREATE TABLE dbo.CrmQuotations(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, QuotationNo varchar(30) NOT NULL, AccountId int NOT NULL REFERENCES dbo.CrmAccounts(Id), ContactId int NULL REFERENCES dbo.CrmContacts(Id),
 OpportunityId int NULL REFERENCES dbo.CrmOpportunities(Id), QuoteDate date NOT NULL, ValidUntil date NULL, Currency char(3) NOT NULL CONSTRAINT DF_CrmQuotes_Cur DEFAULT 'INR',
 SubTotal decimal(19,2) NOT NULL, DiscountPct decimal(5,2) NOT NULL CONSTRAINT DF_CrmQuotes_D DEFAULT 0 CONSTRAINT CK_CrmQuotes_D CHECK(DiscountPct BETWEEN 0 AND 100),
 TaxAmount decimal(19,2) NOT NULL CONSTRAINT DF_CrmQuotes_T DEFAULT 0, Total decimal(19,2) NOT NULL, Terms nvarchar(1500) NULL, Remarks nvarchar(500) NULL,
 Status varchar(20) NOT NULL CONSTRAINT DF_CrmQuotes_S DEFAULT 'Draft' CONSTRAINT CK_CrmQuotes_S CHECK(Status IN('Draft','Pending Approval','Approved','Rejected','Sent','Accepted','Declined','Cancelled')),
 SapDocEntry int NULL, SapDocNum int NULL, SalespersonUser nvarchar(128) NULL, Active bit NOT NULL CONSTRAINT DF_CrmQuotes_A DEFAULT 1, Version int NOT NULL CONSTRAINT DF_CrmQuotes_V DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_CrmQuotes_C DEFAULT SYSUTCDATETIME(), UpdatedAt datetime2 NULL, CONSTRAINT UQ_CrmQuotes_No UNIQUE(Company,QuotationNo));
IF OBJECT_ID('dbo.CrmQuotationLines','U') IS NULL
CREATE TABLE dbo.CrmQuotationLines(
 QuotationId int NOT NULL REFERENCES dbo.CrmQuotations(Id), Line int NOT NULL, ItemCode nvarchar(50) NULL, Description nvarchar(300) NOT NULL, Uom nvarchar(20) NULL,
 Quantity decimal(19,4) NOT NULL CONSTRAINT CK_CrmQLines_Q CHECK(Quantity>0), UnitPrice decimal(19,4) NOT NULL CONSTRAINT CK_CrmQLines_P CHECK(UnitPrice>=0),
 DiscountPct decimal(5,2) NOT NULL CONSTRAINT DF_CrmQLines_D DEFAULT 0, TaxPct decimal(5,2) NOT NULL CONSTRAINT DF_CrmQLines_T DEFAULT 0,
 CONSTRAINT PK_CrmQuotationLines PRIMARY KEY(QuotationId,Line));

COMMIT;
