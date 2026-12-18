-- Rollback of 054: deletes the approved-recipient list (the bridge then refuses every number). Safe to re-run.
DROP TABLE IF EXISTS dbo.SvcWhatsAppRecipients;
