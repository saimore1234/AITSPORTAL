-- 052 Customer sign-in (WhatsApp OTP), customer sessions, messaging switches and templates. PORTAL database only. Idempotent.
-- Everything is OFF by default: no message is sent until an authorised administrator switches delivery on. Rollback: 052_..._Rollback.sql
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcCustomers','U') IS NULL OR COL_LENGTH('dbo.SvcVisits','OwnerUser') IS NULL THROW 50052,'052 needs migrations 046 to 050 first.',1;
IF OBJECT_ID('dbo.SvcMessageSettings','U') IS NULL
CREATE TABLE dbo.SvcMessageSettings(
  Company nvarchar(64) NOT NULL PRIMARY KEY,
  AutoNotifications bit NOT NULL CONSTRAINT DF_SvcMsgSet_Auto DEFAULT 0,   -- ticket / assignment / visit notices
  OtpDelivery bit NOT NULL CONSTRAINT DF_SvcMsgSet_Otp DEFAULT 0,          -- customer sign-in and closure codes
  Provider varchar(24) NOT NULL CONSTRAINT DF_SvcMsgSet_Prov DEFAULT 'WhatsAppWeb',
  OtpPepper nvarchar(400) NULL,                                            -- server secret for code digests (data-protected), created on first use
  UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL, Version int NOT NULL CONSTRAINT DF_SvcMsgSet_Ver DEFAULT 1);
IF OBJECT_ID('dbo.SvcMessageTemplates','U') IS NULL
CREATE TABLE dbo.SvcMessageTemplates(
  Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, EventKey varchar(40) NOT NULL, Body nvarchar(500) NOT NULL,
  Enabled bit NOT NULL DEFAULT 1, UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL, CONSTRAINT UQ_SvcMsgTpl UNIQUE(Company,EventKey));
IF OBJECT_ID('dbo.SvcCustomerOtps','U') IS NULL
CREATE TABLE dbo.SvcCustomerOtps(
  Id bigint IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, CustomerId int NOT NULL, Mobile varchar(16) NOT NULL,
  Digest char(64) NOT NULL, Issued datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), Expires datetime2 NOT NULL, Failures int NOT NULL DEFAULT 0, Used bit NOT NULL DEFAULT 0);
IF OBJECT_ID('dbo.SvcCustomerSessions','U') IS NULL
CREATE TABLE dbo.SvcCustomerSessions(
  Id bigint IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, CustomerId int NOT NULL, Mobile varchar(16) NOT NULL,
  TokenHash char(64) NOT NULL, Created datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), Expires datetime2 NOT NULL, Revoked bit NOT NULL DEFAULT 0,
  CONSTRAINT UQ_SvcCustSess_Token UNIQUE(TokenHash));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcCustomerOtps_Mobile') CREATE INDEX IX_SvcCustomerOtps_Mobile ON dbo.SvcCustomerOtps(Company,Mobile,Issued);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcCustomerSessions_Customer') CREATE INDEX IX_SvcCustomerSessions_Customer ON dbo.SvcCustomerSessions(Company,CustomerId);
COMMIT;
