-- Rolls back 068_ServiceBilling.sql. Run only on a database where no invoice or payment has been recorded through it.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcBillingAudit') IS NOT NULL DROP TABLE dbo.SvcBillingAudit;
IF OBJECT_ID('dbo.SvcPayments') IS NOT NULL DROP TABLE dbo.SvcPayments;
IF OBJECT_ID('dbo.SvcPaymentRequests') IS NOT NULL DROP TABLE dbo.SvcPaymentRequests;
IF OBJECT_ID('dbo.SvcBillingLines') IS NOT NULL DROP TABLE dbo.SvcBillingLines;
IF OBJECT_ID('dbo.SvcBilling') IS NOT NULL DROP TABLE dbo.SvcBilling;
IF OBJECT_ID('dbo.SvcBillingSettings') IS NOT NULL DROP TABLE dbo.SvcBillingSettings;
IF COL_LENGTH('dbo.SvcMessages','PaymentRequestId') IS NOT NULL ALTER TABLE dbo.SvcMessages DROP COLUMN PaymentRequestId;
COMMIT;
