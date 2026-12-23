/* Bigger service catalogue for the DEMO COPY (never production).
   1) Adds 20 machine items (IT-3000nn) with price, service charge, tax, warranty and PM frequency.
   2) Gives EVERY serviceable machine item three spare parts of its own (SP-<item>-1..3: service kit, sensor/switch, seal/gasket kit) with unit price and opening stock in warehouse SVC,
      and lists them as that machine's usual spares.
   3) Registers EVERY machine item as equipment at EVERY active customer's first site (serial <item>-<customer code>), no AMC, warranty as per the item.
   Tagged CreatedBy='demo-catalogue'. Safe to run twice. Nothing is sent to anyone; SAP is not touched.
   Usage: sqlcmd -S localhost -E -C -d SapB1Portal_ServiceDemo -I -b -i SeedItemCatalogue.sql */
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @co nvarchar(20)='AOPL', @tag nvarchar(50)='demo-catalogue', @now datetime2=SYSUTCDATETIME(), @today date=CAST(SYSUTCDATETIME() AS date);
BEGIN TRAN;
CREATE TABLE #I(code varchar(20) COLLATE DATABASE_DEFAULT, name nvarchar(150) COLLATE DATABASE_DEFAULT, grp nvarchar(60) COLLATE DATABASE_DEFAULT, brand nvarchar(60) COLLATE DATABASE_DEFAULT, model nvarchar(60) COLLATE DATABASE_DEFAULT, price decimal(14,2), svc decimal(12,2), wm int, pm varchar(20) COLLATE DATABASE_DEFAULT);
INSERT #I VALUES
('IT-300001',N'Refrigerated Air Dryer 500 CFM',N'Compressors',N'Atlas Pro',N'RD-500',165000,2600,12,'Quarterly'),
('IT-300002',N'Oil-Free Scroll Compressor 7.5 HP',N'Compressors',N'Atlas Pro',N'SC-75',298000,3800,12,'Quarterly'),
('IT-300003',N'Reciprocating Air Compressor 10 HP',N'Compressors',N'Atlas Pro',N'RC-10',124000,2400,12,'HalfYearly'),
('IT-300004',N'Water-Cooled Chiller 50 TR',N'Chillers',N'CoolTech',N'CT-50W',1480000,9500,24,'Quarterly'),
('IT-300005',N'Air-Cooled Chiller 10 TR',N'Chillers',N'CoolTech',N'CT-10A',365000,4800,12,'Quarterly'),
('IT-300006',N'Induced Draft Cooling Tower 100 TR',N'Chillers',N'CoolTech',N'CTW-100',420000,5200,12,'HalfYearly'),
('IT-300007',N'Vacuum Pump 63 m3/h',N'Pumps',N'Hydroflow',N'VP-63',186000,2800,12,'HalfYearly'),
('IT-300008',N'Multistage Booster Pump 10 HP',N'Pumps',N'Hydroflow',N'BP-10M',142000,2500,12,'HalfYearly'),
('IT-300009',N'Submersible Dewatering Pump 7.5 HP',N'Pumps',N'Hydroflow',N'SD-75',78000,1900,12,'HalfYearly'),
('IT-300010',N'Reverse Osmosis Plant 5000 LPH',N'Water treatment',N'AquaPure',N'AQ-5000',845000,6400,12,'Quarterly'),
('IT-300011',N'Softener Plant 20 m3/h',N'Water treatment',N'AquaPure',N'SF-20',265000,3100,12,'HalfYearly'),
('IT-300012',N'Effluent Treatment Dosing Skid',N'Water treatment',N'AquaPure',N'DS-300',198000,2700,12,'Quarterly'),
('IT-300013',N'Diesel Generator 250 kVA',N'Power',N'PowerGen',N'PG-250D',1980000,9800,24,'Quarterly'),
('IT-300014',N'Online UPS 40 kVA',N'Power',N'PowerGen',N'UP-40',640000,4200,12,'HalfYearly'),
('IT-300015',N'Automatic Voltage Stabiliser 100 kVA',N'Power',N'PowerGen',N'AVS-100',285000,2900,12,'HalfYearly'),
('IT-300016',N'Form Fill Seal Machine',N'Packaging',N'SealMaster',N'FFS-600',735000,5600,12,'Quarterly'),
('IT-300017',N'Shrink Tunnel Wrapper',N'Packaging',N'SealMaster',N'ST-450',215000,2600,12,'HalfYearly'),
('IT-300018',N'Industrial Steam Boiler 1 TPH',N'Boilers',N'ThermoServe',N'SB-1T',925000,7200,12,'Quarterly'),
('IT-300019',N'Thermic Fluid Heater 4 Lakh Kcal',N'Boilers',N'ThermoServe',N'TF-400',780000,6800,12,'Quarterly'),
('IT-300020',N'VFD Control Panel 55 kW',N'Electrical',N'DriveTech',N'VFD-55',310000,3400,12,'HalfYearly');
INSERT dbo.SvcItems(Company,ItemCode,Name,ItemGroup,Category,Brand,Manufacturer,Model,Uom,TracksSerial,TracksBatch,WarrantyMonths,AmcMonths,PmFrequency,InstallRequired,Serviceable,IsSparePart,PurchaseCost,SellingPrice,ServiceCharge,HsnSac,TaxPercent,Active,CreatedBy,CreatedAt,Version)
SELECT @co,i.code,i.name,i.grp,'Machinery',i.brand,i.brand,i.model,'Nos',1,0,i.wm,12,i.pm,1,1,0,ROUND(i.price*0.78,2),i.price,i.svc,'8419',18,1,@tag,@now,1 FROM #I i WHERE NOT EXISTS(SELECT 1 FROM dbo.SvcItems x WHERE x.Company=@co AND x.ItemCode=i.code);

/* three own spares for every serviceable machine item */
CREATE TABLE #S(n int, suffix nvarchar(40) COLLATE DATABASE_DEFAULT, pct decimal(6,4), hsn varchar(10), qty decimal(12,3));
INSERT #S VALUES(1,N'Service Kit',0.0090,'84219900',30),(2,N'Sensor / Switch',0.0040,'90321000',25),(3,N'Seal & Gasket Kit',0.0022,'40169390',40);
INSERT dbo.SvcItems(Company,ItemCode,Name,ItemGroup,Category,Brand,Manufacturer,Model,Uom,TracksSerial,TracksBatch,WarrantyMonths,AmcMonths,PmFrequency,InstallRequired,Serviceable,IsSparePart,PurchaseCost,SellingPrice,ServiceCharge,HsnSac,TaxPercent,Active,CreatedBy,CreatedAt,Version)
SELECT @co,'SP-'+RIGHT(m.ItemCode,6)+'-'+CAST(s.n AS varchar),LEFT(ISNULL(m.Model,m.Name)+N' '+s.suffix,150),'Spares','Spare part',m.Brand,m.Manufacturer,m.Model,'Nos',0,0,0,0,'None',0,0,1,
 ROUND(ISNULL(m.SellingPrice,50000)*s.pct*0.7,2),ROUND(ISNULL(m.SellingPrice,50000)*s.pct,2),0,s.hsn,18,1,@tag,@now,1
FROM dbo.SvcItems m CROSS JOIN #S s WHERE m.Company=@co AND m.IsSparePart=0 AND m.Serviceable=1 AND m.Active=1 AND m.SapItemCode IS NULL
 AND NOT EXISTS(SELECT 1 FROM dbo.SvcItems x WHERE x.Company=@co AND x.ItemCode='SP-'+RIGHT(m.ItemCode,6)+'-'+CAST(s.n AS varchar));
INSERT dbo.SvcStockMovements(Company,ItemId,Warehouse,MovementType,Quantity,UnitCost,Note,RequestKey,CreatedBy)
SELECT @co,sp.Id,'SVC','Receipt',s.qty,sp.PurchaseCost,N'Opening test stock','dc-open-'+sp.ItemCode,@tag FROM dbo.SvcItems sp JOIN #S s ON sp.ItemCode LIKE 'SP-%-'+CAST(s.n AS varchar) WHERE sp.Company=@co AND sp.CreatedBy=@tag AND sp.IsSparePart=1
 AND NOT EXISTS(SELECT 1 FROM dbo.SvcStockMovements m WHERE m.Company=@co AND m.RequestKey='dc-open-'+sp.ItemCode);
INSERT dbo.SvcItemSpares(Company,ItemId,SpareItemId)
SELECT @co,m.Id,sp.Id FROM dbo.SvcItems m JOIN dbo.SvcItems sp ON sp.Company=@co AND sp.ItemCode LIKE 'SP-'+RIGHT(m.ItemCode,6)+'-_' AND sp.CreatedBy=@tag
 WHERE m.Company=@co AND m.IsSparePart=0 AND m.Serviceable=1 AND NOT EXISTS(SELECT 1 FROM dbo.SvcItemSpares x WHERE x.Company=@co AND x.ItemId=m.Id AND x.SpareItemId=sp.Id);

/* every machine item at every active customer's first site */
CREATE TABLE #C(cid int, ccode varchar(30) COLLATE DATABASE_DEFAULT, cname nvarchar(150) COLLATE DATABASE_DEFAULT, mobile varchar(20) COLLATE DATABASE_DEFAULT, site nvarchar(120) COLLATE DATABASE_DEFAULT, scode varchar(20) COLLATE DATABASE_DEFAULT, addr nvarchar(300) COLLATE DATABASE_DEFAULT);
INSERT #C SELECT c.Id,ISNULL(c.CustomerCode,'C'+CAST(c.Id AS varchar)),c.Name,c.Mobile,s.Site,s.Code,s.Address FROM dbo.SvcCustomers c
 CROSS APPLY(SELECT TOP 1 Site,Code,Address FROM dbo.SvcSites WHERE Company=@co AND CustomerId=c.Id AND Active=1 ORDER BY Code) s WHERE c.Company=@co AND c.Active=1;
DECLARE @eq int=(SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(EquipmentCode,4,10) AS int)),0) FROM dbo.SvcAssets WHERE Company=@co);
CREATE TABLE #A(rn int identity, cid int, itemid int, serial varchar(60) COLLATE DATABASE_DEFAULT);
INSERT #A(cid,itemid,serial) SELECT c.cid,i.Id,LEFT(RIGHT(i.ItemCode,6)+'-'+c.ccode,60) FROM #C c CROSS JOIN dbo.SvcItems i
 WHERE i.Company=@co AND i.IsSparePart=0 AND i.Serviceable=1 AND i.Active=1 AND i.SapItemCode IS NULL AND NOT EXISTS(SELECT 1 FROM dbo.SvcAssets a WHERE a.Company=@co AND a.Customer=c.cname AND a.Code=c.scode AND a.ItemId=i.Id);
INSERT dbo.SvcAssets(Company,Customer,Mobile,OrderNo,Site,Code,Address,SubLocation,Serial,Item,Model,ItemGroup,Description,Coverage,Starts,Ends,CreatedBy,CreatedAt,Active,Version,EquipmentCode,ItemId,Brand,InstallDate,PurchaseDate,WarrantyStart,WarrantyEnd,Condition,Status,QrToken)
SELECT @co,c.cname,c.mobile,'ORD-'+a.serial,c.site,c.scode,c.addr,N'',a.serial,i.Name,ISNULL(i.Model,N''),ISNULL(i.ItemGroup,N''),i.Name+N' ('+a.serial+N')','None',DATEADD(day,-400,@today),DATEADD(day,-35,@today),@tag,@now,1,1,
 'EQ-'+FORMAT(@eq+a.rn,'000000'),i.Id,ISNULL(i.Brand,N''),DATEADD(day,-400,@today),DATEADD(day,-407,@today),DATEADD(day,-400,@today),DATEADD(month,ISNULL(i.WarrantyMonths,12),DATEADD(day,-400,@today)),'Good','Active',LOWER(REPLACE(CAST(NEWID() AS varchar(36)),'-',''))
FROM #A a JOIN #C c ON c.cid=a.cid JOIN dbo.SvcItems i ON i.Id=a.itemid;
COMMIT;
SELECT (SELECT COUNT(*) FROM dbo.SvcItems WHERE Company=@co AND IsSparePart=0 AND Serviceable=1) machineItems,(SELECT COUNT(*) FROM dbo.SvcItems WHERE Company=@co AND IsSparePart=1) spareItems,
 (SELECT COUNT(*) FROM dbo.SvcItemSpares) itemSpareLinks,(SELECT COUNT(*) FROM dbo.SvcAssets WHERE Company=@co) machinesRegistered,(SELECT COUNT(*) FROM #C) customers;
