-- Portal only. Run with sqlcmd -b against the portal catalog.
SET XACT_ABORT ON;
IF OBJECT_ID('dbo.UserRoles','U') IS NULL OR OBJECT_ID('dbo.OCRD') IS NOT NULL
    THROW 50062, 'Select the portal database.', 1;
IF OBJECT_ID('dbo.ProjectRecords','U') IS NULL
BEGIN
    CREATE TABLE dbo.ProjectRecords (
        Id int IDENTITY PRIMARY KEY,
        Company nvarchar(64) NOT NULL,
        Kind varchar(32) NOT NULL,
        Payload nvarchar(max) NOT NULL CHECK (ISJSON(Payload)=1),
        CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
        ModifiedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
        ModifiedBy nvarchar(256) NOT NULL,
        Revision int NOT NULL DEFAULT 1,
        Archived bit NOT NULL DEFAULT 0
    );
    CREATE INDEX IX_ProjectRecords_Company ON dbo.ProjectRecords(Company,Archived,Kind);
END;
