-- 054 Approved WhatsApp recipients: the only numbers the WhatsApp bridge may message. Empty by default, so nothing can be sent anywhere. Idempotent.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcMessageSettings','U') IS NULL THROW 50054,'054 needs migration 052 first.',1;
IF OBJECT_ID('dbo.SvcWhatsAppRecipients','U') IS NULL
CREATE TABLE dbo.SvcWhatsAppRecipients(
  Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, Phone varchar(16) NOT NULL, Label nvarchar(100) NULL, Active bit NOT NULL DEFAULT 1,
  AddedBy nvarchar(128) NOT NULL, AddedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), CONSTRAINT UQ_SvcWaRecipients UNIQUE(Company,Phone));
COMMIT;
