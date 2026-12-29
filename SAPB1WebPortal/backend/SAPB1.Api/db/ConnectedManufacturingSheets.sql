-- Run against the portal database before enabling connected manufacturing sheets.
IF OBJECT_ID('dbo.PortalConnectedManufacturingSheet', 'U') IS NULL
CREATE TABLE dbo.PortalConnectedManufacturingSheet (
    Id bigint IDENTITY PRIMARY KEY,
    ScopeKey char(64) NOT NULL,
    CompanyCode nvarchar(50) NOT NULL,
    WorkOrderName nvarchar(200) NOT NULL,
    Kind varchar(20) NOT NULL CHECK (Kind IN ('batch', 'distillation')),
    SheetKey char(36) NOT NULL,
    Version int NOT NULL,
    Revision int NOT NULL,
    Status varchar(12) NOT NULL CHECK (Status IN ('Draft', 'Submitted', 'Approved')),
    Payload nvarchar(max) NOT NULL CHECK (ISJSON(Payload) = 1),
    Actor nvarchar(200) NOT NULL,
    SubmittedBy nvarchar(200) NULL,
    ApprovedBy nvarchar(200) NULL,
    CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT UQ_ConnectedManufacturingSheet UNIQUE (ScopeKey, Kind, SheetKey, Version)
);
