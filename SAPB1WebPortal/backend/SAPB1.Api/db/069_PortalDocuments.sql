SET XACT_ABORT ON;
IF OBJECT_ID('dbo.PortalDocumentDrafts','U') IS NULL
CREATE TABLE dbo.PortalDocumentDrafts(
 Id int IDENTITY PRIMARY KEY,Company nvarchar(64) NOT NULL,Area varchar(10) NOT NULL,
 Kind varchar(32) NOT NULL,CreatedBy nvarchar(128) NOT NULL,RequestKey varchar(80) NOT NULL,
 Payload nvarchar(max) NOT NULL CHECK(ISJSON(Payload)=1),CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 UNIQUE(Company,Area,CreatedBy,RequestKey)
);
