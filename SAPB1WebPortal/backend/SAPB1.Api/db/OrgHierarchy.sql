-- Organization & project relationship management (Service > Hierarchy). Idempotent. Apply to the portal database.
-- Companies/branches reuse SvcCustomers (+SvcParent), projects reuse ProjectRecords (Kind='project'); nothing is duplicated.
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRAN;
IF OBJECT_ID('dbo.OrgDepartment') IS NULL
CREATE TABLE dbo.OrgDepartment(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(100) NOT NULL, Code nvarchar(30) NOT NULL, Name nvarchar(160) NOT NULL,
 ParentId int NULL REFERENCES dbo.OrgDepartment(Id), CustomerId int NULL REFERENCES dbo.SvcCustomers(Id),
 HeadEmployeeId int NULL, Email nvarchar(320) NULL, Phone nvarchar(40) NULL, Location nvarchar(200) NULL,
 Active bit NOT NULL DEFAULT 1, Deleted bit NOT NULL DEFAULT 0, Version int NOT NULL DEFAULT 1,
 CreatedBy nvarchar(256) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), UpdatedBy nvarchar(256) NULL, UpdatedAt datetime2 NULL,
 CONSTRAINT CK_OrgDept_Parent CHECK (ParentId IS NULL OR ParentId<>Id));
IF OBJECT_ID('dbo.OrgEmployee') IS NULL
CREATE TABLE dbo.OrgEmployee(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(100) NOT NULL, EmpNo nvarchar(30) NOT NULL, FullName nvarchar(200) NOT NULL, Photo nvarchar(max) NULL,
 CustomerId int NULL REFERENCES dbo.SvcCustomers(Id), BranchId int NULL REFERENCES dbo.SvcCustomers(Id), DepartmentId int NULL REFERENCES dbo.OrgDepartment(Id),
 Designation nvarchar(160) NULL, ReportsToId int NULL REFERENCES dbo.OrgEmployee(Id),
 Email nvarchar(320) NULL, AltEmail nvarchar(320) NULL, Mobile nvarchar(40) NULL, AltMobile nvarchar(40) NULL, Location nvarchar(200) NULL,
 EmpType nvarchar(40) NOT NULL DEFAULT 'Executive', JoinDate date NULL, Active bit NOT NULL DEFAULT 1, Deleted bit NOT NULL DEFAULT 0,
 PortalUser nvarchar(256) NULL, Remarks nvarchar(1000) NULL, Version int NOT NULL DEFAULT 1,
 CreatedBy nvarchar(256) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), UpdatedBy nvarchar(256) NULL, UpdatedAt datetime2 NULL,
 CONSTRAINT CK_OrgEmp_Self CHECK (ReportsToId IS NULL OR ReportsToId<>Id),
 CONSTRAINT CK_OrgEmp_Type CHECK (EmpType IN ('Director','Department Head','Senior Manager','Manager','Senior Executive','Executive','Project Employee','External Consultant')));
IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_OrgDept_Head')
 ALTER TABLE dbo.OrgDepartment ADD CONSTRAINT FK_OrgDept_Head FOREIGN KEY(HeadEmployeeId) REFERENCES dbo.OrgEmployee(Id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_OrgDept_Code') CREATE UNIQUE INDEX UX_OrgDept_Code ON dbo.OrgDepartment(Company,Code) WHERE Deleted=0;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_OrgDept_Parent') CREATE INDEX IX_OrgDept_Parent ON dbo.OrgDepartment(Company,ParentId);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_OrgEmp_No') CREATE UNIQUE INDEX UX_OrgEmp_No ON dbo.OrgEmployee(Company,EmpNo) WHERE Deleted=0;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_OrgEmp_Email') CREATE UNIQUE INDEX UX_OrgEmp_Email ON dbo.OrgEmployee(Company,Email) WHERE Deleted=0 AND Email IS NOT NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_OrgEmp_Mgr') CREATE INDEX IX_OrgEmp_Mgr ON dbo.OrgEmployee(Company,ReportsToId);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_OrgEmp_Dept') CREATE INDEX IX_OrgEmp_Dept ON dbo.OrgEmployee(Company,DepartmentId);
IF OBJECT_ID('dbo.OrgContactCategory') IS NULL
CREATE TABLE dbo.OrgContactCategory(Id int IDENTITY PRIMARY KEY, Company nvarchar(100) NOT NULL, Name nvarchar(100) NOT NULL, Builtin bit NOT NULL DEFAULT 0, Deleted bit NOT NULL DEFAULT 0);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_OrgCat') CREATE UNIQUE INDEX UX_OrgCat ON dbo.OrgContactCategory(Company,Name) WHERE Deleted=0;
IF OBJECT_ID('dbo.OrgContact') IS NULL
CREATE TABLE dbo.OrgContact(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(100) NOT NULL, CustomerId int NULL REFERENCES dbo.SvcCustomers(Id), CategoryId int NOT NULL REFERENCES dbo.OrgContactCategory(Id),
 Name nvarchar(200) NOT NULL, Designation nvarchar(160) NULL, Email nvarchar(320) NULL, Phone nvarchar(40) NULL, Remarks nvarchar(1000) NULL,
 Active bit NOT NULL DEFAULT 1, Deleted bit NOT NULL DEFAULT 0, Version int NOT NULL DEFAULT 1,
 CreatedBy nvarchar(256) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), UpdatedBy nvarchar(256) NULL, UpdatedAt datetime2 NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_OrgContact_Cust') CREATE INDEX IX_OrgContact_Cust ON dbo.OrgContact(Company,CustomerId);
IF OBJECT_ID('dbo.OrgAssignment') IS NULL
CREATE TABLE dbo.OrgAssignment(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(100) NOT NULL, ProjectId int NOT NULL REFERENCES dbo.ProjectRecords(Id),
 EmployeeId int NULL REFERENCES dbo.OrgEmployee(Id), ContactId int NULL REFERENCES dbo.OrgContact(Id),
 Role nvarchar(60) NOT NULL, ParentAssignmentId int NULL REFERENCES dbo.OrgAssignment(Id),
 StartDate date NOT NULL DEFAULT CAST(SYSUTCDATETIME() AS date), EndDate date NULL, Active bit NOT NULL DEFAULT 1, Notes nvarchar(400) NULL,
 CreatedBy nvarchar(256) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), UpdatedBy nvarchar(256) NULL, UpdatedAt datetime2 NULL,
 CONSTRAINT CK_OrgAsg_One CHECK ((EmployeeId IS NULL AND ContactId IS NOT NULL) OR (EmployeeId IS NOT NULL AND ContactId IS NULL)),
 CONSTRAINT CK_OrgAsg_Dates CHECK (EndDate IS NULL OR EndDate>=StartDate));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_OrgAsg_Project') CREATE INDEX IX_OrgAsg_Project ON dbo.OrgAssignment(Company,ProjectId,Active);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_OrgAsg_Emp') CREATE INDEX IX_OrgAsg_Emp ON dbo.OrgAssignment(Company,EmployeeId,Active);
IF OBJECT_ID('dbo.OrgRelationship') IS NULL
CREATE TABLE dbo.OrgRelationship(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(100) NOT NULL, FromType varchar(12) NOT NULL, FromId int NOT NULL, ToType varchar(12) NOT NULL, ToId int NOT NULL,
 RelType varchar(30) NOT NULL, ProjectId int NULL, StartDate date NOT NULL DEFAULT CAST(SYSUTCDATETIME() AS date), EndDate date NULL, Active bit NOT NULL DEFAULT 1,
 Notes nvarchar(400) NULL, CreatedBy nvarchar(256) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), EndedBy nvarchar(256) NULL,
 CONSTRAINT CK_OrgRel_Dates CHECK (EndDate IS NULL OR EndDate>=StartDate));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_OrgRel_From') CREATE INDEX IX_OrgRel_From ON dbo.OrgRelationship(Company,FromType,FromId,Active);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_OrgRel_To') CREATE INDEX IX_OrgRel_To ON dbo.OrgRelationship(Company,ToType,ToId,Active);
IF OBJECT_ID('dbo.OrgHistory') IS NULL
CREATE TABLE dbo.OrgHistory(Id bigint IDENTITY PRIMARY KEY, Company nvarchar(100) NOT NULL, At datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), Actor nvarchar(256) NOT NULL,
 Entity varchar(20) NOT NULL, EntityId int NOT NULL, Action nvarchar(40) NOT NULL, Detail nvarchar(600) NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_OrgHist') CREATE INDEX IX_OrgHist ON dbo.OrgHistory(Company,At DESC);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_OrgHist_Ent') CREATE INDEX IX_OrgHist_Ent ON dbo.OrgHistory(Company,Entity,EntityId);
INSERT dbo.OrgContactCategory(Company,Name,Builtin) SELECT c.Company,n.Name,1 FROM (SELECT DISTINCT Company FROM dbo.SvcCustomers) c CROSS JOIN (VALUES('Account Office'),('Purchase Office'),('Contract Office')) n(Name)
 WHERE NOT EXISTS(SELECT 1 FROM dbo.OrgContactCategory x WHERE x.Company=c.Company AND x.Name=n.Name AND x.Deleted=0);
COMMIT;
