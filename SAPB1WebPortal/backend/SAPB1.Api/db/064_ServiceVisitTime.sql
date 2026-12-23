-- Customer preference in the site's local time. Existing visits retain a null preference.
SET XACT_ABORT ON;
IF COL_LENGTH('dbo.SvcVisits','PreferredTime') IS NULL
    ALTER TABLE dbo.SvcVisits ADD PreferredTime char(5) NULL;
