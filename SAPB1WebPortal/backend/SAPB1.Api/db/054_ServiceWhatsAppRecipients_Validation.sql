-- Validation for 054. READ ONLY.
SELECT 'table SvcWhatsAppRecipients' Check_, CAST(IIF(OBJECT_ID('dbo.SvcWhatsAppRecipients','U') IS NULL,0,1) AS bit) Passed, NULL Detail;
