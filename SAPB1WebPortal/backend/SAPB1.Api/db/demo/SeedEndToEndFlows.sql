-- DEMO ONLY: run on SapB1Portal_ServiceDemo (never production). Safe to re-run: removes its own rows first.
-- 6 sales chains   : Lead -> Opportunity (Won) -> Quotation -> Order -> Delivery -> A/R Invoice
-- 6 purchase chains: Material Request -> Supplier Quotation -> Purchase Order -> Goods Receipt PO -> A/P Invoice
-- Everything is stored as PORTAL DRAFTS (SapWrites is OFF); nothing is sent to SAP. Owner of the drafts: Admin / company AOPL.
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @Co nvarchar(20)='AOPL', @By nvarchar(100)='Admin';

DELETE FROM dbo.PortalDocumentDrafts WHERE Company=@Co AND CreatedBy=@By AND RequestKey LIKE 'E2E-%';
DELETE FROM dbo.CrmRecords WHERE Company=@Co AND ModifiedBy='e2e-seed';

CREATE TABLE #S(n int PRIMARY KEY, card nvarchar(20), cname nvarchar(100), org nvarchar(120), src int, terr int, owner int, note nvarchar(120),
                lead int, opp int, quo int, ord int, del int, inv int);
INSERT #S(n,card,cname,org,src,terr,owner,note) VALUES
 (1,'C00001','A A A Fragrances',             'AAA Fragrances - bulk aroma chemicals', 11,1,8 ,'Single line, straight through'),
 (2,'C00002','AAKASH ANALYTICAL LABORATORY', 'Aakash Lab - reagent supply',           12,2,9 ,'Two lines'),
 (3,'C00004','AASTHA FRAGRANCES',            'Aastha - trial lot then repeat',        13,3,10,'Partial delivery and partial invoice'),
 (4,'C00006','AB CUBE PRODUCTS LLP',         'AB Cube - annual rate contract',        14,4,8 ,'Line discount'),
 (5,'C00007','ABDUL REHMAN & BROS',          'Abdul Rehman - festive order',          11,1,9 ,'Two lines, different items'),
 (6,'C00008','ABHINAV PERFUMERS',            'Abhinav - export sample to bulk',       12,2,10,'Larger mixed order');
CREATE TABLE #L(n int, ln int, item nvarchar(30), qty decimal(19,6), dqty decimal(19,6), price decimal(19,6), disc decimal(9,4), wh nvarchar(20));
INSERT #L VALUES
 (1,0,'FG0100016',10,10,2150,0,'WHFG0105'),
 (2,0,'FG0100016',5,5,2150,0,'WHFG0105'),(2,1,'FG0100020',20,20,1100,0,'WHFG0105'),
 (3,0,'FG0100048',4,2,2450,0,'WHFG0105'),
 (4,0,'FG0100069',100,100,375,5,'WHFG0105'),
 (5,0,'FG0100623',8,8,2200,0,'WHFG0105'),(5,1,'FG0100016',2,2,2150,0,'WHFG0105'),
 (6,0,'FG0100020',50,50,1100,0,'WHFG0105'),(6,1,'FG0100069',40,40,375,0,'WHFG0105');

DECLARE @n int=1, @lead int, @opp int, @prev int, @val decimal(19,2), @json nvarchar(max), @lines nvarchar(max), @dl nvarchar(max), @head nvarchar(max);
WHILE @n<=6
BEGIN
  SELECT @val=SUM(qty*price*(1-disc/100.0)) FROM #L WHERE n=@n;
  INSERT dbo.CrmRecords(Company,Kind,Payload,ModifiedBy)
    SELECT @Co,'lead',CONCAT('{"status":"Qualified","name":"',STRING_ESCAPE(org,'json'),'","organization":"',STRING_ESCAPE(cname,'json'),
      '","email":"purchase@example.com","owner":"',owner,'","territory":"',terr,'","source":"',src,'","value":"',CAST(@val AS int),'","followUp":"2026-12-30"}'),'e2e-seed' FROM #S WHERE n=@n;
  SET @lead=SCOPE_IDENTITY();
  INSERT dbo.CrmRecords(Company,Kind,Payload,ModifiedBy)
    SELECT @Co,'opportunity',CONCAT('{"status":"Won","name":"',STRING_ESCAPE(org,'json'),'","lead":"',@lead,'","owner":"',owner,'","stage":"18","territory":"',terr,
      '","value":"',CAST(@val AS int),'","probability":"100","closeDate":"2026-12-23"}'),'e2e-seed' FROM #S WHERE n=@n;
  SET @opp=SCOPE_IDENTITY();

  SELECT @lines=STRING_AGG(CONCAT('{"itemCode":"',item,'","quantity":',CAST(qty AS varchar(30)),',"warehouseCode":"',wh,'","unitPrice":',CAST(price AS varchar(30)),
        CASE WHEN disc>0 THEN CONCAT(',"discountPercent":',CAST(disc AS varchar(20))) ELSE '' END,',"taxCode":"GST18"}'),',') WITHIN GROUP(ORDER BY ln) FROM #L WHERE n=@n;
  SELECT @dl=STRING_AGG(CONCAT('{"itemCode":"',item,'","quantity":',CAST(dqty AS varchar(30)),',"warehouseCode":"',wh,'","unitPrice":',CAST(price AS varchar(30)),
        CASE WHEN disc>0 THEN CONCAT(',"discountPercent":',CAST(disc AS varchar(20))) ELSE '' END,',"taxCode":"GST18"}'),',') WITHIN GROUP(ORDER BY ln) FROM #L WHERE n=@n;
  SELECT @head=CONCAT('"cardName":"',STRING_ESCAPE(cname,'json'),'","cardCode":"',card,'","docDate":"2026-12-23","dueDate":"2026-12-30","taxDate":"2026-12-23","shipToCode":"Ship To","payToCode":"Bill To","paymentGroupCode":5,"salesPersonCode":8,"docCurrency":"INR","remarks":"E2E test ',n,' - ',STRING_ESCAPE(note,'json'),'"') FROM #S WHERE n=@n;

  SET @json=CONCAT('{"crmOpportunityId":',@opp,',',@head,',"lines":[',@lines,']}');
  INSERT dbo.PortalDocumentDrafts(Company,Area,CreatedBy,Kind,RequestKey,Payload) VALUES(@Co,'sales',@By,'quotations',CONCAT('E2E-S',@n,'-quotations'),@json);
  SET @prev=SCOPE_IDENTITY(); UPDATE #S SET lead=@lead,opp=@opp,quo=@prev WHERE n=@n;
  SET @json=CONCAT('{"portalSourceId":',@prev,',"portalSourceKind":"quotations",',@head,',"lines":[',@lines,']}');
  INSERT dbo.PortalDocumentDrafts(Company,Area,CreatedBy,Kind,RequestKey,Payload) VALUES(@Co,'sales',@By,'orders',CONCAT('E2E-S',@n,'-orders'),@json);
  SET @prev=SCOPE_IDENTITY(); UPDATE #S SET ord=@prev WHERE n=@n;
  SET @json=CONCAT('{"portalSourceId":',@prev,',"portalSourceKind":"orders",',@head,',"lines":[',@dl,']}');
  INSERT dbo.PortalDocumentDrafts(Company,Area,CreatedBy,Kind,RequestKey,Payload) VALUES(@Co,'sales',@By,'deliveries',CONCAT('E2E-S',@n,'-deliveries'),@json);
  SET @prev=SCOPE_IDENTITY(); UPDATE #S SET del=@prev WHERE n=@n;
  SET @json=CONCAT('{"portalSourceId":',@prev,',"portalSourceKind":"deliveries",',@head,',"lines":[',@dl,']}');
  INSERT dbo.PortalDocumentDrafts(Company,Area,CreatedBy,Kind,RequestKey,Payload) VALUES(@Co,'sales',@By,'invoices',CONCAT('E2E-S',@n,'-invoices'),@json);
  SET @prev=SCOPE_IDENTITY(); UPDATE #S SET inv=@prev WHERE n=@n;
  SET @n+=1;
END

CREATE TABLE #P(n int PRIMARY KEY, card nvarchar(20), cname nvarchar(100), note nvarchar(120), req int, rfq int, po int, grpo int, apinv int);
INSERT #P(n,card,cname,note) VALUES
 (1,'V00001','AKSHAY CHEMICALS ( PURCHASE)',      'Packing bottles, full receipt'),
 (2,'V00002','AROMATIC INGREDIENTS (P) LTD-CR',   'Two lines'),
 (3,'V00003','AROMAX TRADING (P) LTD. - PURCHASE','Partial receipt, partial bill'),
 (4,'V00004','ASHAPURA AROMAS PVT LTD.(PUR)',     'Price negotiated on quotation'),
 (5,'V00005','ASSOCIATE ALLIED CHEMICALS (INDIA) PVT. LTD.(PUR)','Maintenance spares'),
 (6,'V00006','BALAJI TRADING CO. (PUR)',          'Mixed order');
CREATE TABLE #PL(n int, ln int, item nvarchar(30), qty decimal(19,6), rqty decimal(19,6), price decimal(19,6), wh nvarchar(20));
INSERT #PL VALUES
 (1,0,'PM0100037',5000,5000,9.5,'WHPM0102'),
 (2,0,'PM0100037',2000,2000,9.2,'WHPM0102'),(2,1,'EN0100974',20,20,145,'WHEN0101'),
 (3,0,'EN0101103',100,60,45,'WHEN0101'),
 (4,0,'EN0101127',30,30,290,'WHEN0101'),
 (5,0,'EN0101102',50,50,58,'WHEN0101'),(5,1,'EN0100993',10,10,210,'WHEN0101'),
 (6,0,'PM0100037',3000,3000,9.3,'WHPM0102'),(6,1,'EN0101104',25,25,175,'WHEN0101'),(6,2,'EN0101190',40,40,95,'WHEN0101');

DECLARE @rl nvarchar(max), @pl nvarchar(max), @gl nvarchar(max), @ph nvarchar(max);
SET @n=1;
WHILE @n<=6
BEGIN
  SELECT @rl=STRING_AGG(CONCAT('{"itemCode":"',item,'","quantity":',CAST(qty AS varchar(30)),',"warehouseCode":"',wh,'"}'),',') WITHIN GROUP(ORDER BY ln) FROM #PL WHERE n=@n;
  SELECT @pl=STRING_AGG(CONCAT('{"itemCode":"',item,'","quantity":',CAST(qty AS varchar(30)),',"warehouseCode":"',wh,'","unitPrice":',CAST(price AS varchar(30)),',"taxCode":"GST18"}'),',') WITHIN GROUP(ORDER BY ln) FROM #PL WHERE n=@n;
  SELECT @gl=STRING_AGG(CONCAT('{"itemCode":"',item,'","quantity":',CAST(rqty AS varchar(30)),',"warehouseCode":"',wh,'","unitPrice":',CAST(price AS varchar(30)),',"taxCode":"GST18"}'),',') WITHIN GROUP(ORDER BY ln) FROM #PL WHERE n=@n;
  SELECT @ph=CONCAT('"cardName":"',STRING_ESCAPE(cname,'json'),'","cardCode":"',card,'","docDate":"2026-12-23","dueDate":"2026-12-30","taxDate":"2026-12-23","docCurrency":"INR","remarks":"E2E test P',n,' - ',STRING_ESCAPE(note,'json'),'"') FROM #P WHERE n=@n;

  SET @json=CONCAT('{"docDate":"2026-12-23","dueDate":"2026-12-26","taxDate":"2026-12-23","docCurrency":"INR","remarks":"E2E test P',@n,' - material request","lines":[',@rl,']}');
  INSERT dbo.PortalDocumentDrafts(Company,Area,CreatedBy,Kind,RequestKey,Payload) VALUES(@Co,'purchase',@By,'requests',CONCAT('E2E-P',@n,'-requests'),@json);
  SET @prev=SCOPE_IDENTITY(); UPDATE #P SET req=@prev WHERE n=@n;
  SET @json=CONCAT('{"portalSourceId":',@prev,',"portalSourceKind":"requests",',@ph,',"lines":[',@pl,']}');
  INSERT dbo.PortalDocumentDrafts(Company,Area,CreatedBy,Kind,RequestKey,Payload) VALUES(@Co,'purchase',@By,'quotations',CONCAT('E2E-P',@n,'-quotations'),@json);
  SET @prev=SCOPE_IDENTITY(); UPDATE #P SET rfq=@prev WHERE n=@n;
  SET @json=CONCAT('{"portalSourceId":',@prev,',"portalSourceKind":"quotations",',@ph,',"lines":[',@pl,']}');
  INSERT dbo.PortalDocumentDrafts(Company,Area,CreatedBy,Kind,RequestKey,Payload) VALUES(@Co,'purchase',@By,'orders',CONCAT('E2E-P',@n,'-orders'),@json);
  SET @prev=SCOPE_IDENTITY(); UPDATE #P SET po=@prev WHERE n=@n;
  SET @json=CONCAT('{"portalSourceId":',@prev,',"portalSourceKind":"orders",',@ph,',"lines":[',@gl,']}');
  INSERT dbo.PortalDocumentDrafts(Company,Area,CreatedBy,Kind,RequestKey,Payload) VALUES(@Co,'purchase',@By,'grpo',CONCAT('E2E-P',@n,'-grpo'),@json);
  SET @prev=SCOPE_IDENTITY(); UPDATE #P SET grpo=@prev WHERE n=@n;
  SET @json=CONCAT('{"portalSourceId":',@prev,',"portalSourceKind":"grpo",',@ph,',"lines":[',@gl,']}');
  INSERT dbo.PortalDocumentDrafts(Company,Area,CreatedBy,Kind,RequestKey,Payload) VALUES(@Co,'purchase',@By,'invoices',CONCAT('E2E-P',@n,'-invoices'),@json);
  SET @prev=SCOPE_IDENTITY(); UPDATE #P SET apinv=@prev WHERE n=@n;
  SET @n+=1;
END

SELECT n,cname,lead,opp,quo AS quotation,ord AS sales_order,del AS delivery,inv AS ar_invoice FROM #S ORDER BY n;
SELECT n,cname,req AS material_request,rfq AS supplier_quotation,po AS purchase_order,grpo,apinv AS ap_invoice FROM #P ORDER BY n;
DROP TABLE #S,#L,#P,#PL;
