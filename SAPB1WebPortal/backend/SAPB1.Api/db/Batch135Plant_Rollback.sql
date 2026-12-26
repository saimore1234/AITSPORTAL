IF DB_NAME() <> 'SapB1Portal_ServiceDemo' THROW 50001,'Demo database only',1;
DROP TABLE IF EXISTS dbo.PpcB135Audit, dbo.PpcB135Balance, dbo.PpcB135TankEvent, dbo.PpcB135TankCalibration, dbo.PpcB135Tank, dbo.PpcB135QcRequest, dbo.PpcB135Template, dbo.PpcB135SourcePage;
