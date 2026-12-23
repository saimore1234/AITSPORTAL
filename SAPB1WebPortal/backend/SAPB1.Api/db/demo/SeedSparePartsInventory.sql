/* Spare-parts catalogue with unit prices and opening test stock, for a DEMO COPY of the portal database (never production).
   Technicians pick these in a service call (Parts > search). Price = SvcItems.SellingPrice (ex-tax), tax = TaxPercent, stock = SvcStockMovements in warehouse SVC.
   Tagged CreatedBy='demo-spares'. Safe to run twice (skips existing item codes). SAP is not touched.
   Usage: sqlcmd -S localhost -E -C -d SapB1Portal_ServiceDemo -I -b -i SeedSparePartsInventory.sql */
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @co nvarchar(20)='AOPL', @tag nvarchar(50)='demo-spares', @now datetime2=SYSUTCDATETIME();
BEGIN TRAN;
CREATE TABLE #P(code varchar(20) COLLATE DATABASE_DEFAULT, name nvarchar(150) COLLATE DATABASE_DEFAULT, brand nvarchar(60) COLLATE DATABASE_DEFAULT, model nvarchar(60) COLLATE DATABASE_DEFAULT, uom nvarchar(10) COLLATE DATABASE_DEFAULT, price decimal(12,2), cost decimal(12,2), hsn varchar(10), qty decimal(12,3));
INSERT #P VALUES
('SP-200001',N'Compressor Oil 20 L',N'Atlas Pro',N'CO-20','Can',7200,5100,'27101980',40),
('SP-200002',N'Oil Filter Cartridge',N'Atlas Pro',N'OF-15','Nos',1450,950,'84212300',60),
('SP-200003',N'Drive Belt Set',N'Atlas Pro',N'DB-15','Set',2100,1400,'40103990',25),
('SP-200004',N'Pressure Gauge 0-16 bar',N'Atlas Pro',N'PG-16','Nos',850,520,'90261000',30),
('SP-200005',N'Unloader Valve Kit',N'Atlas Pro',N'UV-15','Kit',5400,3700,'84818090',10),
('SP-200006',N'Refrigerant Gas R410A 11 kg',N'CoolTech',N'GAS-410','Cyl',9800,7400,'29034200',12),
('SP-200007',N'Compressor Contactor 40A',N'CoolTech',N'CT-40A','Nos',1850,1200,'85364900',20),
('SP-200008',N'Run Capacitor 50 uF',N'CoolTech',N'RC-50','Nos',620,380,'85322990',40),
('SP-200009',N'Condenser Fan Blade',N'CoolTech',N'FB-20','Nos',3900,2700,'84145990',8),
('SP-200010',N'Bearing 6205 ZZ',N'Hydroflow',N'BR-6205','Nos',480,290,'84821020',60),
('SP-200011',N'Pump Impeller 5 HP',N'Hydroflow',N'IM-5C','Nos',6200,4300,'84139190',6),
('SP-200012',N'Gasket and O-ring Kit',N'Hydroflow',N'GK-5','Kit',750,430,'40169390',45),
('SP-200013',N'Fuel Filter',N'PowerGen',N'FF-125','Nos',1250,780,'84212300',30),
('SP-200014',N'Starter Battery 12V 100Ah',N'PowerGen',N'BT-100','Nos',8900,6800,'85071000',6),
('SP-200015',N'Sealing Heater Element',N'SealMaster',N'HE-400','Nos',1650,1050,'85168000',15),
('SP-200016',N'Teflon Sealing Tape',N'SealMaster',N'TT-400','Roll',320,180,'39191000',50);
INSERT dbo.SvcItems(Company,ItemCode,Name,ItemGroup,Category,Brand,Manufacturer,Model,Uom,TracksSerial,TracksBatch,WarrantyMonths,AmcMonths,PmFrequency,InstallRequired,Serviceable,IsSparePart,PurchaseCost,SellingPrice,ServiceCharge,HsnSac,TaxPercent,Active,CreatedBy,CreatedAt,Version)
SELECT @co,p.code,p.name,'Spares','Spare part',p.brand,p.brand,p.model,p.uom,0,0,0,0,'None',0,0,1,p.cost,p.price,0,p.hsn,18,1,@tag,@now,1 FROM #P p WHERE NOT EXISTS(SELECT 1 FROM dbo.SvcItems i WHERE i.Company=@co AND i.ItemCode=p.code);
/* opening stock in warehouse SVC (one receipt per item; the request key makes a rerun a no-op) */
INSERT dbo.SvcStockMovements(Company,ItemId,Warehouse,MovementType,Quantity,UnitCost,Note,RequestKey,CreatedBy)
SELECT @co,i.Id,'SVC','Receipt',p.qty,p.cost,N'Opening test stock','ds-open-'+p.code,@tag FROM #P p JOIN dbo.SvcItems i ON i.Company=@co AND i.ItemCode=p.code
 WHERE NOT EXISTS(SELECT 1 FROM dbo.SvcStockMovements m WHERE m.Company=@co AND m.RequestKey='ds-open-'+p.code);
/* the older demo spares that had no stock yet */
INSERT dbo.SvcStockMovements(Company,ItemId,Warehouse,MovementType,Quantity,UnitCost,Note,RequestKey,CreatedBy)
SELECT @co,i.Id,'SVC','Receipt',25,i.SellingPrice*0.7,N'Opening test stock','ds-open-'+i.ItemCode,@tag FROM dbo.SvcItems i
 WHERE i.Company=@co AND i.ItemCode IN('SP-100002','SP-100004') AND NOT EXISTS(SELECT 1 FROM dbo.SvcStockMovements m WHERE m.Company=@co AND m.ItemId=i.Id);
/* "usual spares" for each machine, by brand */
INSERT dbo.SvcItemSpares(Company,ItemId,SpareItemId)
SELECT @co,m.Id,s.Id FROM dbo.SvcItems m JOIN dbo.SvcItems s ON s.Company=m.Company AND s.IsSparePart=1 AND s.Brand=m.Brand
 WHERE m.Company=@co AND m.IsSparePart=0 AND s.CreatedBy=@tag AND NOT EXISTS(SELECT 1 FROM dbo.SvcItemSpares x WHERE x.Company=@co AND x.ItemId=m.Id AND x.SpareItemId=s.Id);
COMMIT;
SELECT i.ItemCode,i.Name,i.SellingPrice price,i.TaxPercent tax,(SELECT SUM(Quantity) FROM dbo.SvcStockMovements m WHERE m.ItemId=i.Id) stock FROM dbo.SvcItems i WHERE i.IsSparePart=1 ORDER BY i.ItemCode;
