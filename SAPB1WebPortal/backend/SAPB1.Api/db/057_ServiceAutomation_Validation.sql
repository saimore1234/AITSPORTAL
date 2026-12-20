-- Validation for 057. READ ONLY. Every row must show Passed = 1.
SET NOCOUNT ON;
DECLARE @r TABLE(Check_ nvarchar(120), Passed bit, Detail nvarchar(200));
INSERT @r SELECT 'table SvcHolidays', IIF(OBJECT_ID('dbo.SvcHolidays','U') IS NULL,0,1), NULL;
INSERT @r SELECT 'column SvcMessages.DedupeKey', IIF(COL_LENGTH('dbo.SvcMessages','DedupeKey') IS NULL,0,1), NULL;
INSERT @r SELECT 'index UX_SvcMessages_Dedupe', IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcMessages_Dedupe'),1,0), NULL;
SELECT Check_, Passed, Detail FROM @r ORDER BY Passed, Check_;
