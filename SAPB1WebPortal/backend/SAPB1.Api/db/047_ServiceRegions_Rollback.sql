-- Rollback of 047. PORTAL database only. Back up first: this DELETES regions, area mappings, technicians and skills.
-- Roll back 048+ first. Safe to re-run.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF EXISTS(SELECT 1 FROM sys.tables WHERE name IN ('SvcAttachments','SvcItems','SvcAmc','SvcSlaPolicies'))
    THROW 50047,'Roll back 048 and later migrations before 047.',1;
IF EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcSites_Region') ALTER TABLE dbo.SvcSites DROP CONSTRAINT FK_SvcSites_Region;
IF EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcVisits_Region') ALTER TABLE dbo.SvcVisits DROP CONSTRAINT FK_SvcVisits_Region;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcVisits_Region' AND object_id=OBJECT_ID('dbo.SvcVisits')) DROP INDEX IX_SvcVisits_Region ON dbo.SvcVisits;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcSites_Region' AND object_id=OBJECT_ID('dbo.SvcSites')) DROP INDEX IX_SvcSites_Region ON dbo.SvcSites;
IF COL_LENGTH('dbo.SvcSites','RegionId') IS NOT NULL ALTER TABLE dbo.SvcSites DROP COLUMN RegionId;
IF COL_LENGTH('dbo.SvcVisits','RegionId') IS NOT NULL ALTER TABLE dbo.SvcVisits DROP COLUMN RegionId;
IF OBJECT_ID('dbo.SvcTechnicianSkills','U') IS NOT NULL DROP TABLE dbo.SvcTechnicianSkills;
IF OBJECT_ID('dbo.SvcTechnicianRegions','U') IS NOT NULL DROP TABLE dbo.SvcTechnicianRegions;
IF OBJECT_ID('dbo.SvcTechnicians','U') IS NOT NULL DROP TABLE dbo.SvcTechnicians;
IF OBJECT_ID('dbo.SvcRegionAreas','U') IS NOT NULL DROP TABLE dbo.SvcRegionAreas;
IF OBJECT_ID('dbo.SvcRegions','U') IS NOT NULL DROP TABLE dbo.SvcRegions;
COMMIT;
