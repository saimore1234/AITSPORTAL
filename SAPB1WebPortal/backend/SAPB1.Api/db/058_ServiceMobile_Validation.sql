SET NOCOUNT ON;
SELECT 'SvcDevices exists' AS [check], IIF(OBJECT_ID('dbo.SvcDevices','U') IS NOT NULL,1,0) AS ok;
SELECT 'SvcDevices token index is unique', IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcDevices_Token' AND is_unique=1),1,0);
SELECT 'SvcInboxRead exists', IIF(OBJECT_ID('dbo.SvcInboxRead','U') IS NOT NULL,1,0);
SELECT 'SvcPushCursor exists', IIF(OBJECT_ID('dbo.SvcPushCursor','U') IS NOT NULL,1,0);
SELECT 'SvcPushLog exists', IIF(OBJECT_ID('dbo.SvcPushLog','U') IS NOT NULL,1,0);
SELECT 'no plain push token stored', IIF(COL_LENGTH('dbo.SvcDevices','Token') IS NULL,1,0);
