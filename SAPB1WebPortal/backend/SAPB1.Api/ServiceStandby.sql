SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRAN;
IF OBJECT_ID('dbo.SvcParent') IS NULL
 CREATE TABLE dbo.SvcParent(Company nvarchar(100),ChildId int,ParentId int NOT NULL,PRIMARY KEY(Company,ChildId),CHECK(ParentId<>ChildId));
IF OBJECT_ID('dbo.SvcStandbyUnit') IS NULL
 CREATE TABLE dbo.SvcStandbyUnit(Id int identity primary key,Company nvarchar(100) not null,Model nvarchar(150) not null,Serial nvarchar(100) not null,UNIQUE(Company,Serial));
IF OBJECT_ID('dbo.SvcLoan') IS NULL BEGIN
 CREATE TABLE dbo.SvcLoan(Id int identity primary key,Company nvarchar(100) not null,VisitId int not null,AssetId int not null,UnitId int references dbo.SvcStandbyUnit(Id),Due date not null,Stage nvarchar(30) not null,Finished datetime2);
 CREATE UNIQUE INDEX UX_LoanUnit ON dbo.SvcLoan(Company,UnitId) WHERE Finished IS NULL AND UnitId IS NOT NULL;
 CREATE UNIQUE INDEX UX_LoanAsset ON dbo.SvcLoan(Company,AssetId) WHERE Finished IS NULL;
END;
IF OBJECT_ID('dbo.SvcSupportLog') IS NULL
 CREATE TABLE dbo.SvcSupportLog(Id int identity primary key,Company nvarchar(100),Actor nvarchar(200),EventName nvarchar(40),RefId int,Note nvarchar(500),Recorded datetime2 default sysutcdatetime());
COMMIT;
