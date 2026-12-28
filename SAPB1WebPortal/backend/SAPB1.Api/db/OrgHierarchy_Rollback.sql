-- Removes the Organization & project relationship tables (all hierarchy data is lost).
SET XACT_ABORT ON;
BEGIN TRAN;
DROP TABLE IF EXISTS dbo.OrgHistory, dbo.OrgRelationship, dbo.OrgAssignment, dbo.OrgContact, dbo.OrgContactCategory;
IF OBJECT_ID('dbo.OrgDepartment') IS NOT NULL ALTER TABLE dbo.OrgDepartment DROP CONSTRAINT IF EXISTS FK_OrgDept_Head;
DROP TABLE IF EXISTS dbo.OrgEmployee, dbo.OrgDepartment;
COMMIT;
