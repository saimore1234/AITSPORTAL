/* Rollback of 063: drops only the portal CRM tables. All leads, accounts, opportunities, activities and quotations are lost; SAP business partners and documents are untouched. Take a backup first. */
DECLARE @sql nvarchar(max)=N'';
SELECT @sql+=N'ALTER TABLE '+QUOTENAME(OBJECT_SCHEMA_NAME(f.parent_object_id))+N'.'+QUOTENAME(OBJECT_NAME(f.parent_object_id))+N' DROP CONSTRAINT '+QUOTENAME(f.name)+N';' FROM sys.foreign_keys f WHERE OBJECT_NAME(f.referenced_object_id) IN ('CrmQuotationLines','CrmQuotations','CrmNotes','CrmActivities','CrmOpportunityHistory','CrmOpportunities','CrmOpportunityStages','CrmLeads','CrmCampaigns','CrmContacts','CrmAccounts');
EXEC sp_executesql @sql;
IF OBJECT_ID('dbo.CrmQuotationLines','U') IS NOT NULL DROP TABLE dbo.CrmQuotationLines;
IF OBJECT_ID('dbo.CrmQuotations','U') IS NOT NULL DROP TABLE dbo.CrmQuotations;
IF OBJECT_ID('dbo.CrmNotes','U') IS NOT NULL DROP TABLE dbo.CrmNotes;
IF OBJECT_ID('dbo.CrmActivities','U') IS NOT NULL DROP TABLE dbo.CrmActivities;
IF OBJECT_ID('dbo.CrmOpportunityHistory','U') IS NOT NULL DROP TABLE dbo.CrmOpportunityHistory;
IF OBJECT_ID('dbo.CrmOpportunities','U') IS NOT NULL DROP TABLE dbo.CrmOpportunities;
IF OBJECT_ID('dbo.CrmOpportunityStages','U') IS NOT NULL DROP TABLE dbo.CrmOpportunityStages;
IF OBJECT_ID('dbo.CrmLeads','U') IS NOT NULL DROP TABLE dbo.CrmLeads;
IF OBJECT_ID('dbo.CrmCampaigns','U') IS NOT NULL DROP TABLE dbo.CrmCampaigns;
IF OBJECT_ID('dbo.CrmContacts','U') IS NOT NULL DROP TABLE dbo.CrmContacts;
IF OBJECT_ID('dbo.CrmAccounts','U') IS NOT NULL DROP TABLE dbo.CrmAccounts;
