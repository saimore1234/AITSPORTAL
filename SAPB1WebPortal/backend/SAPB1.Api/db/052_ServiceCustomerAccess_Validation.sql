-- Validation for 052. READ ONLY. Every row must show Passed = 1.
SET NOCOUNT ON;
SELECT 'table '+t Check_, CAST(IIF(OBJECT_ID('dbo.'+t,'U') IS NULL,0,1) AS bit) Passed, NULL Detail FROM (VALUES('SvcMessageSettings'),('SvcMessageTemplates'),('SvcCustomerOtps'),('SvcCustomerSessions')) v(t)
UNION ALL SELECT 'no company has messaging switched on by this migration', CAST(IIF(OBJECT_ID('dbo.SvcMessageSettings','U') IS NULL OR NOT EXISTS(SELECT 1 FROM dbo.SvcMessageSettings WHERE AutoNotifications=1 OR OtpDelivery=1),1,0) AS bit), 'informational: passes while all switches are off';
