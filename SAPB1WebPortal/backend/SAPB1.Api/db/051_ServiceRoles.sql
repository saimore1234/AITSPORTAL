-- 051 Service roles (data only): seven portal roles built from the existing Service.* permissions. The eighth role in the specification,
-- Customer, is not a portal user: customers sign in through the customer portal (migration 052). PORTAL database only. Idempotent.
-- Existing roles are never changed; a role that already exists with the same name keeps its current grants (only missing ones are added).
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF NOT EXISTS(SELECT 1 FROM dbo.Permissions WHERE PermissionKey='Service.Masters') THROW 50051,'051 needs migration 046 (Service.Masters/Approve/Report permissions).',1;
DECLARE @roles TABLE(Name nvarchar(100), Description nvarchar(400));
INSERT @roles VALUES
 ('Service Super Administrator','Full control of Service: masters, routing, assignment, approvals, reports, messaging switches'),
 ('Service Head','Runs the whole Service department across regions'),
 ('Regional Administrator','Receives and assigns the tickets of the regions they run'),
 ('Service Coordinator','Registers equipment and tickets, assigns technicians'),
 ('Service Technician','Executes assigned calls only'),
 ('Spare Parts Manager','Reads service calls and spare-part reports'),
 ('Service Accountant','Reads service calls and billing reports');
INSERT dbo.Roles(Name,Description,IsSystemRole) SELECT r.Name,r.Description,0 FROM @roles r WHERE NOT EXISTS(SELECT 1 FROM dbo.Roles x WHERE x.Name=r.Name);
DECLARE @grants TABLE(Name nvarchar(100), Perm nvarchar(120));
INSERT @grants VALUES
 ('Service Super Administrator','Service.View'),('Service Super Administrator','Service.Create'),('Service Super Administrator','Service.Edit'),('Service Super Administrator','Service.Assign'),
 ('Service Super Administrator','Service.Masters'),('Service Super Administrator','Service.Approve'),('Service Super Administrator','Service.Report'),
 ('Service Head','Service.View'),('Service Head','Service.Create'),('Service Head','Service.Assign'),('Service Head','Service.Masters'),('Service Head','Service.Approve'),('Service Head','Service.Report'),
 ('Regional Administrator','Service.View'),('Regional Administrator','Service.Create'),('Regional Administrator','Service.Assign'),('Regional Administrator','Service.Approve'),('Regional Administrator','Service.Report'),
 ('Service Coordinator','Service.View'),('Service Coordinator','Service.Create'),('Service Coordinator','Service.Assign'),
 ('Service Technician','Service.View'),('Service Technician','Service.Edit'),
 ('Spare Parts Manager','Service.View'),('Spare Parts Manager','Service.Report'),
 ('Service Accountant','Service.View'),('Service Accountant','Service.Report');
INSERT dbo.RolePermissions(RoleId,PermissionId)
SELECT r.Id,p.Id FROM @grants g JOIN dbo.Roles r ON r.Name=g.Name JOIN dbo.Permissions p ON p.PermissionKey=g.Perm
WHERE NOT EXISTS(SELECT 1 FROM dbo.RolePermissions x WHERE x.RoleId=r.Id AND x.PermissionId=p.Id)
  AND r.Name IN (SELECT Name FROM @roles);
COMMIT;
