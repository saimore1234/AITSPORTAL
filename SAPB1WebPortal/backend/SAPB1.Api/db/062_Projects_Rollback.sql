/* Rollback of 062: drops only the portal Project tables. All projects, tasks, timesheets and budget entries are lost; no SAP record is touched. Take a backup first. */
DECLARE @sql nvarchar(max)=N'';
SELECT @sql+=N'ALTER TABLE '+QUOTENAME(OBJECT_SCHEMA_NAME(f.parent_object_id))+N'.'+QUOTENAME(OBJECT_NAME(f.parent_object_id))+N' DROP CONSTRAINT '+QUOTENAME(f.name)+N';' FROM sys.foreign_keys f WHERE OBJECT_NAME(f.referenced_object_id) IN ('PrjBudgetEntries','PrjTimesheets','PrjResources','PrjChecklists','PrjTaskDependencies','PrjTaskAssignees','PrjTasks','PrjMilestones','PrjStatuses','PrjGroups','PrjBoards','PrjMembers','PrjProjects');
EXEC sp_executesql @sql;
IF OBJECT_ID('dbo.PrjBudgetEntries','U') IS NOT NULL DROP TABLE dbo.PrjBudgetEntries;
IF OBJECT_ID('dbo.PrjTimesheets','U') IS NOT NULL DROP TABLE dbo.PrjTimesheets;
IF OBJECT_ID('dbo.PrjResources','U') IS NOT NULL DROP TABLE dbo.PrjResources;
IF OBJECT_ID('dbo.PrjChecklists','U') IS NOT NULL DROP TABLE dbo.PrjChecklists;
IF OBJECT_ID('dbo.PrjTaskDependencies','U') IS NOT NULL DROP TABLE dbo.PrjTaskDependencies;
IF OBJECT_ID('dbo.PrjTaskAssignees','U') IS NOT NULL DROP TABLE dbo.PrjTaskAssignees;
IF OBJECT_ID('dbo.PrjTasks','U') IS NOT NULL DROP TABLE dbo.PrjTasks;
IF OBJECT_ID('dbo.PrjMilestones','U') IS NOT NULL DROP TABLE dbo.PrjMilestones;
IF OBJECT_ID('dbo.PrjStatuses','U') IS NOT NULL DROP TABLE dbo.PrjStatuses;
IF OBJECT_ID('dbo.PrjGroups','U') IS NOT NULL DROP TABLE dbo.PrjGroups;
IF OBJECT_ID('dbo.PrjBoards','U') IS NOT NULL DROP TABLE dbo.PrjBoards;
IF OBJECT_ID('dbo.PrjMembers','U') IS NOT NULL DROP TABLE dbo.PrjMembers;
IF OBJECT_ID('dbo.PrjProjects','U') IS NOT NULL DROP TABLE dbo.PrjProjects;
