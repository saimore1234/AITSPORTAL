-- Rollback of 051: removes the seven roles ONLY IF no user holds them (otherwise it stops and changes nothing). Safe to re-run.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
DECLARE @names TABLE(Name nvarchar(100));
INSERT @names VALUES('Service Super Administrator'),('Service Head'),('Regional Administrator'),('Service Coordinator'),('Service Technician'),('Spare Parts Manager'),('Service Accountant');
IF EXISTS(SELECT 1 FROM dbo.UserRoles ur JOIN dbo.Roles r ON r.Id=ur.RoleId JOIN @names n ON n.Name=r.Name)
    THROW 50051,'Users still hold these roles. Remove them from the users first.',1;
DELETE rp FROM dbo.RolePermissions rp JOIN dbo.Roles r ON r.Id=rp.RoleId JOIN @names n ON n.Name=r.Name;
DELETE r FROM dbo.Roles r JOIN @names n ON n.Name=r.Name;
COMMIT;
