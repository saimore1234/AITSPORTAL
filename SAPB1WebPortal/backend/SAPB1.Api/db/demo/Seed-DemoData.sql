-- DEMO DATA ONLY. Fictional companies, people and amounts. Run only against the demo copy of the portal database
-- (SapB1Portal_ServiceDemo) with:  sqlcmd -S localhost -E -C -d SapB1Portal_ServiceDemo -I -b -i Seed-DemoData.sql
-- Safe to run twice (each part skips itself when its data is already there). Never run against production.
-- Contains no real phone numbers and nothing here sends a message.
SET NOCOUNT ON; SET XACT_ABORT ON;
IF DB_NAME() NOT LIKE '%ServiceDemo%' THROW 50001, 'Demo seed refuses to run outside the demo database.', 1;
IF OBJECT_ID('dbo.CrmRecords','U') IS NULL OR OBJECT_ID('dbo.PrjProjects','U') IS NULL THROW 50002, 'Apply migrations 061-066 first.', 1;
DECLARE @C nvarchar(64)=N'AOPL', @d date=CAST(SYSUTCDATETIME() AS date), @by nvarchar(256)=N'manager';

/* ======================= PART A: Project Workspace + CRM Workspace (/adv-project, /adv-crm) ======================= */
IF NOT EXISTS (SELECT 1 FROM dbo.CrmAccounts WHERE Company=@C AND AccountNo='ACC-000001')
BEGIN
BEGIN TRAN;
-- Campaigns
INSERT dbo.CrmCampaigns(Company,CampaignNo,Name,CampaignType,StartDate,EndDate,Budget,ExpectedRevenue,ActualCost,TargetAudience,Description,OwnerUser,Status,CreatedBy) VALUES
(@C,'CMP-000001',N'Winter Maintenance Drive','Email',DATEADD(day,-30,@d),DATEADD(day,30,@d),150000,2500000,62000,N'Existing AMC customers',N'Preventive maintenance offer before the season peak',N'Akshay','Active',@by),
(@C,'CMP-000002',N'Industrial Expo Follow-up','Event',DATEADD(day,-60,@d),DATEADD(day,-20,@d),300000,6000000,285000,N'Expo visitors',N'Follow-up on enquiries collected at the expo',N'Neha','Completed',@by),
(@C,'CMP-000003',N'New Year Spares Offer','WhatsApp',DATEADD(day,7,@d),DATEADD(day,45,@d),50000,900000,0,N'Customers with equipment older than 3 years',N'Discounted genuine spares bundle',N'Anurag','Planned',@by);
DECLARE @cmp1 int=(SELECT Id FROM dbo.CrmCampaigns WHERE Company=@C AND CampaignNo='CMP-000001'), @cmp2 int=(SELECT Id FROM dbo.CrmCampaigns WHERE Company=@C AND CampaignNo='CMP-000002');
-- Accounts
INSERT dbo.CrmAccounts(Company,AccountNo,Name,Industry,Territory,Website,Email,Phone,Address,City,State,Country,Pincode,SalespersonUser,Status,CreatedBy) VALUES
(@C,'ACC-000001',N'Sahyadri Textiles Pvt Ltd','Textiles','West','www.example.com','accounts@sahyadri.example.com','+91 00000 10001',N'Plot 14, MIDC Bhosari','Pune','Maharashtra','India','411026',N'Akshay','Active',@by),
(@C,'ACC-000002',N'Kaveri Food Processing','Food & Beverage','South','www.example.com','purchase@kaveri.example.com','+91 00000 10002',N'12 Industrial Layout, Peenya','Bengaluru','Karnataka','India','560058',N'Neha','Active',@by),
(@C,'ACC-000003',N'Narmada Pharma Labs','Pharmaceutical','West','www.example.com','procurement@narmada.example.com','+91 00000 10003',N'GIDC Phase 2, Vapi','Vapi','Gujarat','India','396195',N'Anurag','Active',@by),
(@C,'ACC-000004',N'Himalaya Packaging Co','Packaging','North','www.example.com','info@himalaya.example.com','+91 00000 10004',N'Sector 58, Industrial Area','Noida','Uttar Pradesh','India','201301',N'Akshay','Active',@by),
(@C,'ACC-000005',N'Godavari Auto Components','Automotive','East','www.example.com','buyer@godavari.example.com','+91 00000 10005',N'Chakan Industrial Estate','Pune','Maharashtra','India','410501',N'Neha','Active',@by),
(@C,'ACC-000006',N'Konkan Marine Equipment','Marine','West','www.example.com','sales@konkan.example.com','+91 00000 10006',N'Ratnagiri MIDC','Ratnagiri','Maharashtra','India','415639',N'Anurag','Inactive',@by);
DECLARE @a1 int=(SELECT Id FROM dbo.CrmAccounts WHERE Company=@C AND AccountNo='ACC-000001'),@a2 int=(SELECT Id FROM dbo.CrmAccounts WHERE Company=@C AND AccountNo='ACC-000002'),
        @a3 int=(SELECT Id FROM dbo.CrmAccounts WHERE Company=@C AND AccountNo='ACC-000003'),@a4 int=(SELECT Id FROM dbo.CrmAccounts WHERE Company=@C AND AccountNo='ACC-000004'),
        @a5 int=(SELECT Id FROM dbo.CrmAccounts WHERE Company=@C AND AccountNo='ACC-000005');
-- Contacts
INSERT dbo.CrmContacts(Company,ContactNo,AccountId,FirstName,LastName,ContactName,Designation,Department,Email,Mobile,IsDecisionMaker,IsPrimary,Status,CreatedBy) VALUES
(@C,'CON-000001',@a1,N'Rohit',N'Deshmukh',N'Rohit Deshmukh',N'Plant Head',N'Operations','rohit@sahyadri.example.com','+91 00000 20001',1,1,'Active',@by),
(@C,'CON-000002',@a1,N'Meera',N'Kulkarni',N'Meera Kulkarni',N'Purchase Manager',N'Purchase','meera@sahyadri.example.com','+91 00000 20002',0,0,'Active',@by),
(@C,'CON-000003',@a2,N'Suresh',N'Iyer',N'Suresh Iyer',N'General Manager',N'Management','suresh@kaveri.example.com','+91 00000 20003',1,1,'Active',@by),
(@C,'CON-000004',@a3,N'Dr. Pooja',N'Shah',N'Dr. Pooja Shah',N'Head - Engineering',N'Engineering','pooja@narmada.example.com','+91 00000 20004',1,1,'Active',@by),
(@C,'CON-000005',@a3,N'Kiran',N'Patel',N'Kiran Patel',N'Maintenance Lead',N'Maintenance','kiran@narmada.example.com','+91 00000 20005',0,0,'Active',@by),
(@C,'CON-000006',@a4,N'Ankur',N'Verma',N'Ankur Verma',N'Director',N'Management','ankur@himalaya.example.com','+91 00000 20006',1,1,'Active',@by),
(@C,'CON-000007',@a5,N'Vikas',N'Jadhav',N'Vikas Jadhav',N'Production Manager',N'Production','vikas@godavari.example.com','+91 00000 20007',1,1,'Active',@by),
(@C,'CON-000008',@a2,N'Lakshmi',N'Rao',N'Lakshmi Rao',N'Stores In-charge',N'Stores','lakshmi@kaveri.example.com','+91 00000 20008',0,0,'Active',@by);
-- Leads (statuses spread across the funnel)
INSERT dbo.CrmLeads(Company,LeadNo,LeadName,CompanyName,LeadType,LeadSource,Status,Industry,ContactPerson,Designation,Email,Mobile,City,State,Country,SalespersonUser,Territory,ExpectedRevenue,ExpectedClosing,Probability,Priority,Interest,CampaignId,LastContacted,NextFollowUp,LeadScore,CreatedBy,CreatedAt) VALUES
(@C,'LD-000001',N'Compressor AMC enquiry',N'Bhima Steel Works','Customer','Website','New','Steel',N'Ramesh Pawar',N'Maintenance Head','ramesh@bhima.example.com','+91 00000 30001','Solapur','Maharashtra','India',N'Akshay','West',450000,DATEADD(day,40,@d),20,'Normal',N'Annual maintenance contract',NULL,NULL,DATEADD(day,1,@d),35,@by,DATEADD(day,-2,SYSUTCDATETIME())),
(@C,'LD-000002',N'Chiller replacement',N'Tapi Dairy Cooperative','Customer','Expo','Contacted','Dairy',N'Hemant Gupta',N'Engineer',N'hemant@tapi.example.com','+91 00000 30002','Surat','Gujarat','India',N'Anurag','West',1800000,DATEADD(day,55,@d),30,'High',N'Two 40TR chillers',@cmp2,DATEADD(day,-3,SYSUTCDATETIME()),DATEADD(day,2,@d),55,@by,DATEADD(day,-9,SYSUTCDATETIME())),
(@C,'LD-000003',N'Boiler servicing',N'Mahanadi Paper Mills','Customer','Referral','Qualified','Paper',N'S. Mohanty',N'GM Works',N'mohanty@mahanadi.example.com','+91 00000 30003','Cuttack','Odisha','India',N'Neha','East',950000,DATEADD(day,30,@d),50,'High',N'Boiler overhaul and AMC',NULL,DATEADD(day,-1,SYSUTCDATETIME()),DATEADD(day,3,@d),70,@by,DATEADD(day,-14,SYSUTCDATETIME())),
(@C,'LD-000004',N'Genset spares',N'Ghat Cement Ltd','Customer','Cold Call','Contacted','Cement',N'Prakash Rane',N'Stores Manager',N'prakash@ghat.example.com','+91 00000 30004','Nagpur','Maharashtra','India',N'Akshay','West',320000,DATEADD(day,20,@d),25,'Normal',N'Spare parts for 3 gensets',@cmp1,DATEADD(day,-5,SYSUTCDATETIME()),DATEADD(day,-1,@d),40,@by,DATEADD(day,-11,SYSUTCDATETIME())),
(@C,'LD-000005',N'Air handling unit AMC',N'Sagar Hospitality','Customer','Campaign','Qualified','Hospitality',N'Nisha Menon',N'Facility Manager',N'nisha@sagar.example.com','+91 00000 30005','Goa','Goa','India',N'Neha','South',600000,DATEADD(day,25,@d),55,'Normal',N'AMC for 14 AHUs',@cmp1,DATEADD(day,-2,SYSUTCDATETIME()),DATEADD(day,4,@d),65,@by,DATEADD(day,-18,SYSUTCDATETIME())),
(@C,'LD-000006',N'Pump set supply',N'Yamuna Agro','Customer','Website','Nurturing','Agriculture',N'Deepak Chauhan',N'Owner',N'deepak@yamuna.example.com','+91 00000 30006','Agra','Uttar Pradesh','India',N'Akshay','North',280000,DATEADD(day,90,@d),10,'Low',N'Budget not approved yet',NULL,DATEADD(day,-12,SYSUTCDATETIME()),DATEADD(day,14,@d),20,@by,DATEADD(day,-30,SYSUTCDATETIME())),
(@C,'LD-000007',N'Cold room maintenance',N'Malabar Seafoods','Customer','Referral','New','Seafood',N'Joseph Thomas',N'Operations Head',N'joseph@malabar.example.com','+91 00000 30007','Kochi','Kerala','India',N'Neha','South',510000,DATEADD(day,35,@d),20,'High',N'Four cold rooms',NULL,NULL,DATEADD(day,1,@d),30,@by,DATEADD(day,-1,SYSUTCDATETIME())),
(@C,'LD-000008',N'Used equipment query',N'Aravali Traders','Customer','Cold Call','Unqualified','Trading',N'Mohit Jain',N'Proprietor',NULL,'+91 00000 30008','Jaipur','Rajasthan','India',N'Akshay','North',0,NULL,0,'Low',N'Looking for second-hand equipment only',NULL,DATEADD(day,-20,SYSUTCDATETIME()),NULL,5,@by,DATEADD(day,-25,SYSUTCDATETIME())),
(@C,'LD-000009',N'Plant shutdown service',N'Triveni Chemicals','Customer','Expo','Lost','Chemicals',N'A. Srinivasan',N'Plant Manager',N'srini@triveni.example.com','+91 00000 30009','Chennai','Tamil Nadu','India',N'Anurag','South',700000,NULL,0,'Normal',N'Went with a local vendor',@cmp2,DATEADD(day,-15,SYSUTCDATETIME()),NULL,15,@by,DATEADD(day,-40,SYSUTCDATETIME())),
(@C,'LD-000010',N'Warehouse HVAC retrofit',N'Brahmaputra Logistics','Customer','Website','Contacted','Logistics',N'Rina Das',N'Admin Head',N'rina@brahmaputra.example.com','+91 00000 30010','Guwahati','Assam','India',N'Neha','East',1250000,DATEADD(day,60,@d),30,'Normal',N'Site survey requested',NULL,DATEADD(day,-1,SYSUTCDATETIME()),DATEADD(day,5,@d),45,@by,DATEADD(day,-6,SYSUTCDATETIME()));
UPDATE dbo.CrmLeads SET LostReason=N'Chose a local vendor on price' WHERE Company=@C AND LeadNo='LD-000009';
-- Opportunities across the stages (stage ids come from the company's own stage list)
DECLARE @sQ int=(SELECT Id FROM dbo.CrmOpportunityStages WHERE Company=@C AND Name='Qualification'),@sN int=(SELECT Id FROM dbo.CrmOpportunityStages WHERE Company=@C AND Name='Needs Analysis'),
        @sP int=(SELECT Id FROM dbo.CrmOpportunityStages WHERE Company=@C AND Name='Proposal'),@sG int=(SELECT Id FROM dbo.CrmOpportunityStages WHERE Company=@C AND Name='Negotiation'),
        @sD int=(SELECT Id FROM dbo.CrmOpportunityStages WHERE Company=@C AND Name='Decision Pending'),@sW int=(SELECT Id FROM dbo.CrmOpportunityStages WHERE Company=@C AND Name='Won'),
        @sL int=(SELECT Id FROM dbo.CrmOpportunityStages WHERE Company=@C AND Name='Lost');
INSERT dbo.CrmOpportunities(Company,OpportunityNo,Name,AccountId,ContactId,SalespersonUser,Territory,OpportunityType,Source,Industry,ExpectedRevenue,Currency,StageId,Probability,ExpectedClosing,Products,Priority,Status,ClosedAt,ClosedReason,CampaignId,CreatedBy,CreatedAt) VALUES
(@C,'OPP-000001',N'Sahyadri - plant AMC renewal',@a1,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000001' AND Company=@C),N'Akshay','West','Existing Business','Referral','Textiles',1200000,'INR',@sG,70,DATEADD(day,12,@d),N'AMC - 6 compressors','High','Open',NULL,NULL,NULL,@by,DATEADD(day,-35,SYSUTCDATETIME())),
(@C,'OPP-000002',N'Kaveri - chiller upgrade',@a2,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000003' AND Company=@C),N'Neha','South','New Business','Expo','Food & Beverage',3400000,'INR',@sP,50,DATEADD(day,28,@d),N'2 x 60TR chillers','High','Open',NULL,NULL,@cmp2,@by,DATEADD(day,-28,SYSUTCDATETIME())),
(@C,'OPP-000003',N'Narmada - cleanroom HVAC service',@a3,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000004' AND Company=@C),N'Anurag','West','Existing Business','Website','Pharmaceutical',2100000,'INR',@sD,85,DATEADD(day,6,@d),N'HVAC validation + service','Urgent','Open',NULL,NULL,NULL,@by,DATEADD(day,-50,SYSUTCDATETIME())),
(@C,'OPP-000004',N'Himalaya - packaging line chillers',@a4,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000006' AND Company=@C),N'Akshay','North','New Business','Campaign','Packaging',850000,'INR',@sN,25,DATEADD(day,45,@d),N'Process chiller','Normal','Open',NULL,NULL,@cmp1,@by,DATEADD(day,-10,SYSUTCDATETIME())),
(@C,'OPP-000005',N'Godavari - paint shop dehumidifier',@a5,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000007' AND Company=@C),N'Neha','East','New Business','Cold Call','Automotive',1500000,'INR',@sQ,10,DATEADD(day,70,@d),N'Dehumidification unit','Normal','Open',NULL,NULL,NULL,@by,DATEADD(day,-4,SYSUTCDATETIME())),
(@C,'OPP-000006',N'Sahyadri - spares bundle',@a1,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000002' AND Company=@C),N'Akshay','West','Existing Business','Referral','Textiles',480000,'INR',@sW,100,DATEADD(day,-10,@d),N'Genuine spares kit','Normal','Won',DATEADD(day,-10,SYSUTCDATETIME()),N'Order received',NULL,@by,DATEADD(day,-40,SYSUTCDATETIME())),
(@C,'OPP-000007',N'Kaveri - cold store AMC',@a2,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000008' AND Company=@C),N'Neha','South','Existing Business','Website','Food & Beverage',620000,'INR',@sW,100,DATEADD(day,-22,@d),N'AMC - cold store','Normal','Won',DATEADD(day,-22,SYSUTCDATETIME()),N'Order received',NULL,@by,DATEADD(day,-60,SYSUTCDATETIME())),
(@C,'OPP-000008',N'Narmada - old boiler replacement',@a3,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000005' AND Company=@C),N'Anurag','West','New Business','Expo','Pharmaceutical',2600000,'INR',@sL,0,DATEADD(day,-15,@d),N'Boiler','Normal','Lost',DATEADD(day,-15,SYSUTCDATETIME()),N'Customer postponed the project',@cmp2,@by,DATEADD(day,-70,SYSUTCDATETIME()));
INSERT dbo.CrmOpportunityHistory(OpportunityId,FromStage,ToStage,Probability,ExpectedRevenue,Reason,ChangedBy,ChangedAt)
SELECT o.Id,NULL,s.Name,s.Probability,o.ExpectedRevenue,N'Opportunity created',N'manager',o.CreatedAt FROM dbo.CrmOpportunities o JOIN dbo.CrmOpportunityStages s ON s.Id=o.StageId WHERE o.Company=@C;
-- Activities (some overdue, some today, some done)
INSERT dbo.CrmActivities(Company,ActivityNo,ActivityType,Subject,Description,LeadId,AccountId,OpportunityId,AssignedTo,StartDate,DueDate,CompletedAt,Status,Priority,Outcome,NextAction,CreatedBy) VALUES
(@C,'ACT-000001','Phone Call',N'Call Bhima Steel about AMC scope',NULL,(SELECT Id FROM dbo.CrmLeads WHERE LeadNo='LD-000001' AND Company=@C),NULL,NULL,N'Akshay',DATEADD(hour,10,CAST(DATEADD(day,1,@d) AS datetime2)),DATEADD(hour,10,CAST(DATEADD(day,1,@d) AS datetime2)),NULL,'Planned','Normal',NULL,NULL,@by),
(@C,'ACT-000002','Meeting',N'Review renewal terms with Sahyadri',NULL,NULL,@a1,(SELECT Id FROM dbo.CrmOpportunities WHERE OpportunityNo='OPP-000001' AND Company=@C),N'Akshay',DATEADD(hour,15,CAST(@d AS datetime2)),DATEADD(hour,16,CAST(@d AS datetime2)),NULL,'Planned','High',NULL,NULL,@by),
(@C,'ACT-000003','Site Visit',N'Cleanroom walkthrough at Narmada',NULL,NULL,@a3,(SELECT Id FROM dbo.CrmOpportunities WHERE OpportunityNo='OPP-000003' AND Company=@C),N'Anurag',DATEADD(hour,11,CAST(DATEADD(day,-2,@d) AS datetime2)),DATEADD(hour,13,CAST(DATEADD(day,-2,@d) AS datetime2)),DATEADD(hour,13,CAST(DATEADD(day,-2,@d) AS datetime2)),'Completed','High',N'Scope confirmed, awaiting final price',N'Send revised quotation',@by),
(@C,'ACT-000004','Demo',N'Chiller demo for Kaveri team',NULL,NULL,@a2,(SELECT Id FROM dbo.CrmOpportunities WHERE OpportunityNo='OPP-000002' AND Company=@C),N'Neha',DATEADD(hour,11,CAST(DATEADD(day,3,@d) AS datetime2)),DATEADD(hour,12,CAST(DATEADD(day,3,@d) AS datetime2)),NULL,'Planned','High',NULL,NULL,@by),
(@C,'ACT-000005','Follow-up',N'Chase Ghat Cement for spares list',NULL,(SELECT Id FROM dbo.CrmLeads WHERE LeadNo='LD-000004' AND Company=@C),NULL,NULL,N'Akshay',DATEADD(hour,10,CAST(DATEADD(day,-1,@d) AS datetime2)),DATEADD(hour,10,CAST(DATEADD(day,-1,@d) AS datetime2)),NULL,'Planned','Normal',NULL,NULL,@by),
(@C,'ACT-000006','Email',N'Send brochure to Malabar Seafoods',NULL,(SELECT Id FROM dbo.CrmLeads WHERE LeadNo='LD-000007' AND Company=@C),NULL,NULL,N'Neha',DATEADD(hour,9,CAST(@d AS datetime2)),DATEADD(hour,17,CAST(@d AS datetime2)),NULL,'Planned','Normal',NULL,NULL,@by),
(@C,'ACT-000007','Phone Call',N'Intro call with Mahanadi Paper',NULL,(SELECT Id FROM dbo.CrmLeads WHERE LeadNo='LD-000003' AND Company=@C),NULL,NULL,N'Neha',DATEADD(hour,16,CAST(DATEADD(day,-4,@d) AS datetime2)),DATEADD(hour,16,CAST(DATEADD(day,-4,@d) AS datetime2)),DATEADD(hour,16,CAST(DATEADD(day,-4,@d) AS datetime2)),'Completed','Normal',N'Interested, wants a survey',N'Schedule site survey',@by),
(@C,'ACT-000008','Task',N'Prepare Himalaya chiller sizing sheet',NULL,NULL,@a4,(SELECT Id FROM dbo.CrmOpportunities WHERE OpportunityNo='OPP-000004' AND Company=@C),N'Akshay',DATEADD(hour,10,CAST(DATEADD(day,2,@d) AS datetime2)),DATEADD(hour,18,CAST(DATEADD(day,2,@d) AS datetime2)),NULL,'Planned','Normal',NULL,NULL,@by),
(@C,'ACT-000009','WhatsApp',N'Share AMC proposal summary with Sagar Hospitality',NULL,(SELECT Id FROM dbo.CrmLeads WHERE LeadNo='LD-000005' AND Company=@C),NULL,NULL,N'Neha',DATEADD(hour,12,CAST(DATEADD(day,4,@d) AS datetime2)),DATEADD(hour,12,CAST(DATEADD(day,4,@d) AS datetime2)),NULL,'Planned','Normal',NULL,NULL,@by),
(@C,'ACT-000010','Meeting',N'Contract signing - Kaveri cold store AMC',NULL,NULL,@a2,(SELECT Id FROM dbo.CrmOpportunities WHERE OpportunityNo='OPP-000007' AND Company=@C),N'Neha',DATEADD(hour,11,CAST(DATEADD(day,-23,@d) AS datetime2)),DATEADD(hour,12,CAST(DATEADD(day,-23,@d) AS datetime2)),DATEADD(hour,12,CAST(DATEADD(day,-23,@d) AS datetime2)),'Completed','High',N'Signed',NULL,@by);
-- Quotations
INSERT dbo.CrmQuotations(Company,QuotationNo,AccountId,ContactId,OpportunityId,QuoteDate,ValidUntil,Currency,SubTotal,DiscountPct,TaxAmount,Total,Terms,Status,SalespersonUser,CreatedBy) VALUES
(@C,'QT-000001',@a1,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000001' AND Company=@C),(SELECT Id FROM dbo.CrmOpportunities WHERE OpportunityNo='OPP-000001' AND Company=@C),DATEADD(day,-8,@d),DATEADD(day,22,@d),'INR',1200000,5,205200,1345200,N'50% advance, balance on completion. Valid for 30 days.','Sent',N'Akshay',@by),
(@C,'QT-000002',@a2,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000003' AND Company=@C),(SELECT Id FROM dbo.CrmOpportunities WHERE OpportunityNo='OPP-000002' AND Company=@C),DATEADD(day,-3,@d),DATEADD(day,27,@d),'INR',3400000,12,538560,3530560,N'Delivery in 10 weeks. Installation included.','Pending Approval',N'Neha',@by),
(@C,'QT-000003',@a1,(SELECT Id FROM dbo.CrmContacts WHERE ContactNo='CON-000002' AND Company=@C),(SELECT Id FROM dbo.CrmOpportunities WHERE OpportunityNo='OPP-000006' AND Company=@C),DATEADD(day,-30,@d),DATEADD(day,0,@d),'INR',480000,0,86400,566400,N'Ex-works. Payment within 15 days.','Accepted',N'Akshay',@by);
INSERT dbo.CrmQuotationLines(QuotationId,Line,ItemCode,Description,Uom,Quantity,UnitPrice,DiscountPct,TaxPct)
SELECT q.Id,1,NULL,N'Annual maintenance - screw compressor (6 nos)',N'Nos',6,150000,0,18 FROM dbo.CrmQuotations q WHERE q.Company=@C AND q.QuotationNo='QT-000001' UNION ALL
SELECT q.Id,2,NULL,N'Emergency breakdown cover (24x7)',N'Year',1,300000,0,18 FROM dbo.CrmQuotations q WHERE q.Company=@C AND q.QuotationNo='QT-000001' UNION ALL
SELECT q.Id,1,NULL,N'60TR water-cooled chiller',N'Nos',2,1500000,0,18 FROM dbo.CrmQuotations q WHERE q.Company=@C AND q.QuotationNo='QT-000002' UNION ALL
SELECT q.Id,2,NULL,N'Installation and commissioning',N'Lot',1,400000,0,18 FROM dbo.CrmQuotations q WHERE q.Company=@C AND q.QuotationNo='QT-000002' UNION ALL
SELECT q.Id,1,NULL,N'Genuine spares kit - compressor overhaul',N'Kit',4,120000,0,18 FROM dbo.CrmQuotations q WHERE q.Company=@C AND q.QuotationNo='QT-000003';
INSERT dbo.CrmNotes(Company,EntityType,EntityId,Body,CreatedBy) VALUES
(@C,'Account',@a1,N'Key textile customer. Renewal is due next month - prefers a multi-year contract.',N'Akshay'),
(@C,'Opportunity',(SELECT Id FROM dbo.CrmOpportunities WHERE OpportunityNo='OPP-000003' AND Company=@C),N'Customer wants validation documents included in the price.',N'Anurag'),
(@C,'Lead',(SELECT Id FROM dbo.CrmLeads WHERE LeadNo='LD-000003' AND Company=@C),N'Referred by an existing customer. Survey requested before pricing.',N'Neha');

-- Projects
INSERT dbo.PrjProjects(Company,ProjectNo,Code,Name,Description,ProjectType,Category,CustomerName,ContactPerson,ManagerUser,OwnerUser,Department,Branch,Priority,Status,StartDate,PlannedEnd,ActualStart,EstimatedBudget,ApprovedBudget,Currency,BillingType,ProjectValue,ExpectedRevenue,Tags,CoverColor,Notes,CrmAccountId,CreatedBy) VALUES
(@C,'PRJ-000001','CHL-KAV','Kaveri chiller installation',N'Supply, install and commission two 60TR chillers at the Bengaluru plant.','Installation','Customer',N'Kaveri Food Processing',N'Suresh Iyer',N'Neha',N'Neha',N'Projects',N'Bengaluru','High','In Progress',DATEADD(day,-40,@d),DATEADD(day,50,@d),DATEADD(day,-38,@d),2600000,2600000,'INR','Fixed',3400000,3400000,N'chiller,install','#2563eb',N'Civil work completed. Awaiting chiller delivery.',@a2,@by),
(@C,'PRJ-000002','AMC-SAH','Sahyadri AMC mobilisation',N'Set up AMC schedules, spares stock and technician roster for the renewed contract.','Service','Customer',N'Sahyadri Textiles Pvt Ltd',N'Rohit Deshmukh',N'Akshay',N'Akshay',N'Service',N'Pune','Normal','In Progress',DATEADD(day,-20,@d),DATEADD(day,25,@d),DATEADD(day,-20,@d),300000,300000,'INR','Time & Material',1200000,1200000,N'amc',N'#16a34a',NULL,@a1,@by),
(@C,'PRJ-000003','HVAC-NAR','Narmada cleanroom HVAC service',N'Annual validation and service of cleanroom air handling units.','Service','Customer',N'Narmada Pharma Labs',N'Dr. Pooja Shah',N'Anurag',N'Anurag',N'Service',N'Vapi','Urgent','At Risk',DATEADD(day,-60,@d),DATEADD(day,-5,@d),DATEADD(day,-58,@d),1500000,1500000,'INR','Fixed',2100000,2100000,N'hvac,pharma',N'#dc2626',N'Delayed - waiting for customer shutdown window.',@a3,@by),
(@C,'PRJ-000004','ERP-INT','Internal - portal rollout',N'Roll out the new AITS portal modules to all branches.','Internal','Internal',NULL,NULL,N'manager',N'manager',N'IT',N'Head Office','Normal','Planning',DATEADD(day,10,@d),DATEADD(day,90,@d),NULL,400000,400000,'INR','Non-billable',0,0,N'internal',N'#7c3aed',NULL,NULL,@by);
DECLARE @p1 int=(SELECT Id FROM dbo.PrjProjects WHERE Company=@C AND ProjectNo='PRJ-000001'),@p2 int=(SELECT Id FROM dbo.PrjProjects WHERE Company=@C AND ProjectNo='PRJ-000002'),
        @p3 int=(SELECT Id FROM dbo.PrjProjects WHERE Company=@C AND ProjectNo='PRJ-000003'),@p4 int=(SELECT Id FROM dbo.PrjProjects WHERE Company=@C AND ProjectNo='PRJ-000004');
INSERT dbo.PrjMembers(ProjectId,Username,Role,CostRate,AddedBy) VALUES
(@p1,N'Neha','Manager',900,@by),(@p1,N'Rhuel','Member',650,@by),(@p1,N'Sunil','Member',700,@by),(@p1,N'Swati','Reviewer',800,@by),
(@p2,N'Akshay','Manager',900,@by),(@p2,N'Anurag','Member',750,@by),(@p2,N'Swati','Member',800,@by),
(@p3,N'Anurag','Manager',900,@by),(@p3,N'Rhuel','Member',650,@by),(@p3,N'Sunil','Member',700,@by),
(@p4,N'manager','Manager',1000,@by),(@p4,N'Akshay','Member',900,@by),(@p4,N'Neha','Member',900,@by);
-- Groups + board for every project (same defaults the application creates)
INSERT dbo.PrjGroups(Company,ProjectId,Name,Color,LinkedStatus,SortOrder)
SELECT @C,p.Id,g.Name,g.Color,g.Linked,g.Ord FROM dbo.PrjProjects p CROSS JOIN (VALUES (N'To Do','#64748b','To Do',0),(N'In Progress','#2563eb','In Progress',1),(N'Under Review','#d97706','Pending Review',2),(N'Completed','#16a34a','Completed',3),(N'On Hold','#7c3aed','On Hold',4)) g(Name,Color,Linked,Ord)
WHERE p.Company=@C AND p.Id IN (@p1,@p2,@p3,@p4);
INSERT dbo.PrjBoards(Company,ProjectId,Name,Description,DefaultView,IsDefault,CreatedBy) SELECT @C,Id,N'Main board',N'All tasks of the project','Table',1,@by FROM dbo.PrjProjects WHERE Company=@C AND Id IN (@p1,@p2,@p3,@p4);
-- Milestones
INSERT dbo.PrjMilestones(Company,ProjectId,MilestoneNo,Name,Description,PlannedDate,ActualDate,OwnerUser,Status,IsCritical,CreatedBy) VALUES
(@C,@p1,'MS-000001',N'Civil work complete',NULL,DATEADD(day,-15,@d),DATEADD(day,-14,@d),N'Rhuel','Achieved',0,@by),
(@C,@p1,'MS-000002',N'Chillers delivered at site',NULL,DATEADD(day,10,@d),NULL,N'Neha','In Progress',1,@by),
(@C,@p1,'MS-000003',N'Commissioning and handover',NULL,DATEADD(day,48,@d),NULL,N'Neha','Pending',1,@by),
(@C,@p2,'MS-000004',N'AMC schedules generated',NULL,DATEADD(day,5,@d),NULL,N'Akshay','In Progress',0,@by),
(@C,@p3,'MS-000005',N'Shutdown window agreed',NULL,DATEADD(day,-10,@d),NULL,N'Anurag','Missed',1,@by),
(@C,@p4,'MS-000006',N'Pilot branch live',NULL,DATEADD(day,40,@d),NULL,N'manager','Pending',0,@by);
DECLARE @m1 int=(SELECT Id FROM dbo.PrjMilestones WHERE Company=@C AND MilestoneNo='MS-000002');
-- Tasks (project 1 has a real dependency chain)
DECLARE @gTodo1 int=(SELECT Id FROM dbo.PrjGroups WHERE ProjectId=@p1 AND Name='To Do'),@gProg1 int=(SELECT Id FROM dbo.PrjGroups WHERE ProjectId=@p1 AND Name='In Progress'),@gRev1 int=(SELECT Id FROM dbo.PrjGroups WHERE ProjectId=@p1 AND Name='Under Review'),@gDone1 int=(SELECT Id FROM dbo.PrjGroups WHERE ProjectId=@p1 AND Name='Completed');
INSERT dbo.PrjTasks(Company,ProjectId,BoardId,TaskNo,Title,Description,TaskType,AssigneeUser,ReviewerUser,Priority,Status,GroupId,MilestoneId,StartDate,DueDate,CompletedAt,EstimatedHours,Progress,Labels,SortOrder,CreatedBy) VALUES
(@C,@p1,NULL,'T-000001',N'Site survey and foundation drawing',NULL,'Task',N'Rhuel',N'Neha','Normal','Completed',@gDone1,NULL,DATEADD(day,-38,@d),DATEADD(day,-30,@d),DATEADD(day,-30,SYSUTCDATETIME()),24,100,N'survey',1,@by),
(@C,@p1,NULL,'T-000002',N'Foundation and civil work',NULL,'Task',N'Rhuel',N'Neha','High','Completed',@gDone1,NULL,DATEADD(day,-29,@d),DATEADD(day,-15,@d),DATEADD(day,-14,SYSUTCDATETIME()),80,100,N'civil',2,@by),
(@C,@p1,NULL,'T-000003',N'Chiller dispatch from factory',NULL,'Task',N'Neha',N'Swati','High','In Progress',@gProg1,@m1,DATEADD(day,-3,@d),DATEADD(day,10,@d),NULL,16,60,N'logistics',3,@by),
(@C,@p1,NULL,'T-000004',N'Rigging and positioning',NULL,'Task',N'Sunil',N'Neha','High','To Do',@gTodo1,NULL,DATEADD(day,11,@d),DATEADD(day,16,@d),NULL,40,0,N'install',4,@by),
(@C,@p1,NULL,'T-000005',N'Piping and electrical connections',NULL,'Task',N'Sunil',N'Neha','High','To Do',@gTodo1,NULL,DATEADD(day,17,@d),DATEADD(day,30,@d),NULL,96,0,N'install',5,@by),
(@C,@p1,NULL,'T-000006',N'Pressure test and charging',NULL,'Task',N'Rhuel',N'Swati','Urgent','To Do',@gTodo1,NULL,DATEADD(day,31,@d),DATEADD(day,36,@d),NULL,32,0,N'commissioning',6,@by),
(@C,@p1,NULL,'T-000007',N'Commissioning and customer training',NULL,'Task',N'Neha',N'Swati','High','To Do',@gTodo1,NULL,DATEADD(day,37,@d),DATEADD(day,48,@d),NULL,48,0,N'handover',7,@by),
(@C,@p1,NULL,'T-000008',N'Review civil inspection report',NULL,'Task',N'Swati',N'Neha','Normal','Pending Review',@gRev1,NULL,DATEADD(day,-14,@d),DATEADD(day,-12,@d),NULL,4,90,N'review',8,@by);
DECLARE @t3 int=(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000003'),@t4 int=(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000004'),@t5 int=(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000005'),
        @t6 int=(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000006'),@t7 int=(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000007');
INSERT dbo.PrjTaskDependencies(TaskId,DependsOnId,LagDays) VALUES (@t4,@t3,1),(@t5,@t4,1),(@t6,@t5,1),(@t7,@t6,1);
DECLARE @gTodo2 int=(SELECT Id FROM dbo.PrjGroups WHERE ProjectId=@p2 AND Name='To Do'),@gProg2 int=(SELECT Id FROM dbo.PrjGroups WHERE ProjectId=@p2 AND Name='In Progress'),@gDone2 int=(SELECT Id FROM dbo.PrjGroups WHERE ProjectId=@p2 AND Name='Completed'),
        @gProg3 int=(SELECT Id FROM dbo.PrjGroups WHERE ProjectId=@p3 AND Name='In Progress'),@gHold3 int=(SELECT Id FROM dbo.PrjGroups WHERE ProjectId=@p3 AND Name='On Hold'),@gTodo4 int=(SELECT Id FROM dbo.PrjGroups WHERE ProjectId=@p4 AND Name='To Do');
INSERT dbo.PrjTasks(Company,ProjectId,TaskNo,Title,TaskType,AssigneeUser,ReviewerUser,Priority,Status,GroupId,StartDate,DueDate,CompletedAt,EstimatedHours,Progress,Labels,SortOrder,CreatedBy) VALUES
(@C,@p2,'T-000009',N'Collect equipment list from customer','Task',N'Anurag',N'Akshay','Normal','Completed',@gDone2,DATEADD(day,-20,@d),DATEADD(day,-14,@d),DATEADD(day,-15,SYSUTCDATETIME()),12,100,N'amc',1,@by),
(@C,@p2,'T-000010',N'Create AMC schedules in portal','Task',N'Swati',N'Akshay','High','In Progress',@gProg2,DATEADD(day,-10,@d),DATEADD(day,5,@d),NULL,20,55,N'amc',2,@by),
(@C,@p2,'T-000011',N'Stock critical spares at Pune store','Task',N'Anurag',N'Akshay','Normal','To Do',@gTodo2,DATEADD(day,3,@d),DATEADD(day,14,@d),NULL,16,0,N'spares',3,@by),
(@C,@p2,'T-000012',N'Brief assigned technicians','Task',N'Akshay',NULL,'Normal','To Do',@gTodo2,DATEADD(day,15,@d),DATEADD(day,18,@d),NULL,6,0,N'training',4,@by),
(@C,@p3,'T-000013',N'Agree shutdown window with customer','Task',N'Anurag',N'Sunil','Urgent','Blocked',@gHold3,DATEADD(day,-40,@d),DATEADD(day,-10,@d),NULL,8,30,N'blocked',1,@by),
(@C,@p3,'T-000014',N'AHU filter replacement','Task',N'Rhuel',N'Anurag','High','In Progress',@gProg3,DATEADD(day,-20,@d),DATEADD(day,-1,@d),NULL,30,70,N'service',2,@by),
(@C,@p3,'T-000015',N'Airflow and particle count validation','Task',N'Sunil',N'Anurag','High','To Do',NULL,DATEADD(day,0,@d),DATEADD(day,7,@d),NULL,40,0,N'validation',3,@by),
(@C,@p4,'T-000016',N'Prepare branch rollout checklist','Task',N'Akshay',N'manager','Normal','To Do',@gTodo4,DATEADD(day,10,@d),DATEADD(day,20,@d),NULL,10,0,N'internal',1,@by);
INSERT dbo.PrjTaskAssignees(TaskId,Username,AddedBy) SELECT Id,AssigneeUser,@by FROM dbo.PrjTasks WHERE Company=@C AND AssigneeUser IS NOT NULL;
INSERT dbo.PrjChecklists(TaskId,Text,Done,SortOrder,DoneBy,DoneAt) VALUES
(@t4,N'Crane booked',0,1,NULL,NULL),(@t4,N'Rigging plan approved by customer',0,2,NULL,NULL),(@t4,N'Safety permit obtained',0,3,NULL,NULL),
(@t3,N'Factory inspection report received',1,1,N'Neha',SYSUTCDATETIME()),(@t3,N'Transport booked',1,2,N'Neha',SYSUTCDATETIME()),(@t3,N'Insurance confirmed',0,3,NULL,NULL);
-- Timesheets, budget entries, resource allocation
INSERT dbo.PrjTimesheets(Company,TimesheetNo,Username,ProjectId,TaskId,WorkDate,StartTime,EndTime,BreakMinutes,Hours,BillableHours,Description,Status,SubmittedAt,ApprovedBy,ApprovedAt,CreatedBy) VALUES
(@C,'TS-000001',N'Rhuel',@p1,(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000002'),DATEADD(day,-20,@d),'09:00','17:30',30,8,8,N'Shuttering and reinforcement','Approved',DATEADD(day,-19,SYSUTCDATETIME()),N'Neha',DATEADD(day,-19,SYSUTCDATETIME()),N'Rhuel'),
(@C,'TS-000002',N'Rhuel',@p1,(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000002'),DATEADD(day,-19,@d),'09:00','17:30',30,8,8,N'Concrete pour','Approved',DATEADD(day,-18,SYSUTCDATETIME()),N'Neha',DATEADD(day,-18,SYSUTCDATETIME()),N'Rhuel'),
(@C,'TS-000003',N'Neha',@p1,@t3,DATEADD(day,-2,@d),'10:00','14:00',0,4,4,N'Dispatch coordination with factory','Submitted',DATEADD(day,-1,SYSUTCDATETIME()),NULL,NULL,N'Neha'),
(@C,'TS-000004',N'Swati',@p2,(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000010'),DATEADD(day,-3,@d),'09:30','16:30',60,6,6,N'Entering equipment and schedules','Approved',DATEADD(day,-2,SYSUTCDATETIME()),N'Akshay',DATEADD(day,-2,SYSUTCDATETIME()),N'Swati'),
(@C,'TS-000005',N'Swati',@p2,(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000010'),DATEADD(day,-1,@d),'09:30','15:30',30,5.5,5.5,N'AMC schedule review','Submitted',SYSUTCDATETIME(),NULL,NULL,N'Swati'),
(@C,'TS-000006',N'Rhuel',@p3,(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000014'),DATEADD(day,-4,@d),'08:30','17:00',45,7.75,7.75,N'Filter replacement - block A','Approved',DATEADD(day,-3,SYSUTCDATETIME()),N'Anurag',DATEADD(day,-3,SYSUTCDATETIME()),N'Rhuel'),
(@C,'TS-000007',N'Sunil',@p3,(SELECT Id FROM dbo.PrjTasks WHERE Company=@C AND TaskNo='T-000014'),DATEADD(day,-3,@d),'08:30','17:00',45,7.75,0,N'Waiting for access - non billable','Draft',NULL,NULL,NULL,N'Sunil');
INSERT dbo.PrjBudgetEntries(Company,ProjectId,EntryDate,Kind,Category,Description,Amount,Reference,CreatedBy) VALUES
(@C,@p1,DATEADD(day,-36,@d),'Cost',N'Materials',N'Foundation material',210000,N'PO-DEMO-101',@by),
(@C,@p1,DATEADD(day,-28,@d),'Cost',N'Labour',N'Civil contractor - first bill',185000,N'INV-DEMO-2201',@by),
(@C,@p1,DATEADD(day,-14,@d),'Cost',N'Labour',N'Civil contractor - final bill',140000,N'INV-DEMO-2230',@by),
(@C,@p1,DATEADD(day,-30,@d),'Revenue',N'Advance',N'50% advance received',1700000,N'RCPT-DEMO-31',@by),
(@C,@p2,DATEADD(day,-12,@d),'Cost',N'Spares',N'Initial spares stock',95000,N'PO-DEMO-118',@by),
(@C,@p3,DATEADD(day,-40,@d),'Cost',N'Materials',N'HEPA filters',520000,N'PO-DEMO-099',@by),
(@C,@p3,DATEADD(day,-25,@d),'Cost',N'Labour',N'Subcontract technicians',380000,N'INV-DEMO-2188',@by),
(@C,@p3,DATEADD(day,-20,@d),'Cost',N'Travel',N'Vapi site stay',460000,N'EXP-DEMO-14',@by);
INSERT dbo.PrjResources(Company,ProjectId,Username,Role,Department,AllocationPct,PlannedHours,StartDate,EndDate,CreatedBy) VALUES
(@C,@p1,N'Rhuel',N'Installation engineer',N'Projects',60,300,DATEADD(day,-38,@d),DATEADD(day,48,@d),@by),
(@C,@p1,N'Sunil',N'Installation engineer',N'Projects',50,240,DATEADD(day,10,@d),DATEADD(day,48,@d),@by),
(@C,@p3,N'Rhuel',N'Service engineer',N'Service',40,120,DATEADD(day,-20,@d),DATEADD(day,10,@d),@by),
(@C,@p2,N'Swati',N'Coordinator',N'Service',70,160,DATEADD(day,-15,@d),DATEADD(day,25,@d),@by);
-- Approval waiting for the demo (discount above the threshold)
INSERT dbo.WfApprovals(Company,Module,EntityType,EntityId,Title,Detail,Level,Status,RequestedBy)
SELECT @C,'Crm','Quotation',Id,N'Approve quotation QT-000002 - Kaveri Food Processing',N'12% discount on a Rs 34 lakh order',1,'Pending',N'Neha' FROM dbo.CrmQuotations WHERE Company=@C AND QuotationNo='QT-000002';
-- counters continue after the demo numbers
MERGE dbo.WfCounters t USING (VALUES ('CrmAccount',6),('CrmContact',8),('CrmLead',10),('CrmOpportunity',8),('CrmActivity',10),('CrmCampaign',3),('CrmQuotation',3),('Project',4),('Task',16),('Milestone',6),('Timesheet',7)) s(k,v)
 ON t.Company=@C AND t.Kind=s.k WHEN MATCHED AND t.Value<s.v THEN UPDATE SET Value=s.v WHEN NOT MATCHED THEN INSERT(Company,Kind,Value) VALUES(@C,s.k,s.v);
COMMIT;
PRINT 'Part A (Project Workspace / CRM Workspace) loaded.';
END ELSE PRINT 'Part A already present - skipped.';
