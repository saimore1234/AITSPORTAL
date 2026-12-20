/* Rollback of 058: drops only the tables 058 created. Device registrations and read marks are lost; no service record is touched. */
IF OBJECT_ID('dbo.SvcPushLog','U') IS NOT NULL DROP TABLE dbo.SvcPushLog;
IF OBJECT_ID('dbo.SvcPushCursor','U') IS NOT NULL DROP TABLE dbo.SvcPushCursor;
IF OBJECT_ID('dbo.SvcInboxRead','U') IS NOT NULL DROP TABLE dbo.SvcInboxRead;
IF OBJECT_ID('dbo.SvcDevices','U') IS NOT NULL DROP TABLE dbo.SvcDevices;
