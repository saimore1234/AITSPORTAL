-- Validation for 051. READ ONLY. Every row must show Passed = 1.
SET NOCOUNT ON;
SELECT n.Name Check_, CAST(IIF(EXISTS(SELECT 1 FROM dbo.Roles r WHERE r.Name=n.Name),1,0) AS bit) Passed, NULL Detail
FROM (VALUES('Service Super Administrator'),('Service Head'),('Regional Administrator'),('Service Coordinator'),('Service Technician'),('Spare Parts Manager'),('Service Accountant')) n(Name)
UNION ALL SELECT 'Technician cannot assign or create', CAST(IIF(NOT EXISTS(SELECT 1 FROM dbo.RolePermissions rp JOIN dbo.Roles r ON r.Id=rp.RoleId JOIN dbo.Permissions p ON p.Id=rp.PermissionId
  WHERE r.Name='Service Technician' AND p.PermissionKey IN ('Service.Assign','Service.Create','Service.Masters','Service.Approve')),1,0) AS bit), NULL
UNION ALL SELECT 'Regional Administrator cannot edit masters', CAST(IIF(NOT EXISTS(SELECT 1 FROM dbo.RolePermissions rp JOIN dbo.Roles r ON r.Id=rp.RoleId JOIN dbo.Permissions p ON p.Id=rp.PermissionId
  WHERE r.Name='Regional Administrator' AND p.PermissionKey='Service.Masters'),1,0) AS bit), NULL;
