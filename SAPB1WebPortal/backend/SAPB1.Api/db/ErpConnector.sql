IF OBJECT_ID('dbo.PortalErpNext','U') IS NULL
CREATE TABLE dbo.PortalErpNext(
 Company nvarchar(100) NOT NULL PRIMARY KEY,
 Origin nvarchar(512) NOT NULL,
 LoginName nvarchar(200) NOT NULL,
 ExternalCompany nvarchar(200) NOT NULL,
 ProtectedToken nvarchar(max) NOT NULL,
 Enabled bit NOT NULL,
 UpdatedBy nvarchar(200) NOT NULL,
 UpdatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
);
