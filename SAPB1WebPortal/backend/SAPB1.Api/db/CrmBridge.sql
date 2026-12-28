SET XACT_ABORT ON;
IF OBJECT_ID('dbo.CrmRecords') IS NULL THROW 50001,'Select portal database',1;
IF OBJECT_ID('dbo.CrmPush') IS NULL CREATE TABLE dbo.CrmPush(
 RecordId int primary key references dbo.CrmRecords(Id),Destination nvarchar(800) not null,
 RemoteName nvarchar(255),State varchar(24) not null,Info nvarchar(500),SyncedRevision int,Updated datetime2 default sysutcdatetime());
IF OBJECT_ID('dbo.CrmFiles') IS NULL CREATE TABLE dbo.CrmFiles(
 Id int identity primary key,RecordId int references dbo.CrmRecords(Id),FileName nvarchar(200),Content varbinary(max),UploadedBy nvarchar(200),Uploaded datetime2 default sysutcdatetime());
