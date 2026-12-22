/* Rollback of 061: drops only the portal Wf* tables (counters, settings, approvals, notifications, activity, comments, files, saved filters). Permission rows for the Project and Crm modules are left in place, because roles may already use them. Take a backup first. */
DECLARE @sql nvarchar(max)=N'';
SELECT @sql+=N'ALTER TABLE '+QUOTENAME(OBJECT_SCHEMA_NAME(f.parent_object_id))+N'.'+QUOTENAME(OBJECT_NAME(f.parent_object_id))+N' DROP CONSTRAINT '+QUOTENAME(f.name)+N';' FROM sys.foreign_keys f WHERE OBJECT_NAME(f.referenced_object_id) IN ('WfSavedFilters','WfFiles','WfComments','WfActivity','WfNotifications','WfApprovals','WfSettings','WfCounters');
EXEC sp_executesql @sql;
IF OBJECT_ID('dbo.WfSavedFilters','U') IS NOT NULL DROP TABLE dbo.WfSavedFilters;
IF OBJECT_ID('dbo.WfFiles','U') IS NOT NULL DROP TABLE dbo.WfFiles;
IF OBJECT_ID('dbo.WfComments','U') IS NOT NULL DROP TABLE dbo.WfComments;
IF OBJECT_ID('dbo.WfActivity','U') IS NOT NULL DROP TABLE dbo.WfActivity;
IF OBJECT_ID('dbo.WfNotifications','U') IS NOT NULL DROP TABLE dbo.WfNotifications;
IF OBJECT_ID('dbo.WfApprovals','U') IS NOT NULL DROP TABLE dbo.WfApprovals;
IF OBJECT_ID('dbo.WfSettings','U') IS NOT NULL DROP TABLE dbo.WfSettings;
IF OBJECT_ID('dbo.WfCounters','U') IS NOT NULL DROP TABLE dbo.WfCounters;
