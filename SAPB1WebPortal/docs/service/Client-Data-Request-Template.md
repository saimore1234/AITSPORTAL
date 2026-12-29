# Service Module: Sample Data Request

Please fill in one Excel sheet per section below. Keep the column headings exactly as shown.
Rows marked **(required)** must be filled. Everything else is optional, so leave it blank if you don't have it.

**How much:** 10 to 20 real rows per sheet is enough. Please include a mix, for example one customer with several sites, one product under warranty and one out of warranty.
**Please do not send:** bank details, passwords, or personal data of people who have not agreed to share it.

---

## Sheet 1: Customers
| Column | Example | Notes |
|---|---|---|
| Customer Code (required) | C0001 | Your code. SAP code if one exists |
| Customer Name (required) | Sharma Foods Pvt Ltd | |
| Category | Industrial / Retail / Hospital | |
| Primary Contact Person (required) | Ramesh Sharma | |
| Mobile (required) | 98xxxxxx01 | |
| Alternate Mobile | | |
| WhatsApp Number | | |
| WhatsApp consent given? | Yes / No | Needed before we message them |
| Email | | |
| GSTIN | | |
| PAN | | |
| Billing Address | | |
| Shipping Address | | |
| Payment Terms | 30 days | |

## Sheet 2: Customer Sites / Service Locations
A customer can have many sites.

| Column | Example |
|---|---|
| Customer Code (required) | C0001 |
| Site Name (required) | Plant 2, Pune |
| Site Contact Person | |
| Site Phone | |
| Site Email | |
| Address | |
| City | |
| District | |
| State | |
| Country | |
| Postal Code | |
| Map link or Latitude and Longitude | |
| Service Region | West |

## Sheet 3: Products / Equipment Models You Service
| Column | Example | Notes |
|---|---|---|
| Item Code (required) | PUMP-100 | |
| Item Name (required) | Centrifugal Pump 100 | |
| Brand / Manufacturer | | |
| Model | | |
| Capacity / Rating | 5 HP | |
| Item Group | Pumps | |
| Is it a spare part? | Yes / No | |
| Serial numbers tracked? | Yes / No | |
| Batch numbers tracked? | Yes / No | |
| Installation required? | Yes / No | |
| Warranty (months) | 12 | |
| AMC period (months) | 12 | |
| Preventive maintenance frequency | Quarterly | |
| HSN / SAC | | |
| Tax % | 18 | |
| Selling price | | |
| Service charge | | |
| Spare parts used on this product | SP-001, SP-002 | List the item codes |
| Manual or datasheet | | Attach the file if you have one |

## Sheet 4: Installed Equipment (assets at customer sites)
This is the most important sheet. It lets us show warranty, service history and AMC status per machine.

| Column | Example |
|---|---|
| Serial Number (required) | SN-000123 |
| Item Code (required) | PUMP-100 |
| Customer Code (required) | C0001 |
| Site Name (required) | Plant 2, Pune |
| Location inside site (building, floor, line) | |
| Sales Order or Invoice No. | |
| Purchase Date | |
| Installation Date | |
| Installed By | |
| Warranty Start | |
| Warranty End | |
| AMC Start | |
| AMC End | |
| Condition | Good / Needs repair |
| Last Service Date | |

## Sheet 5: AMC / Service Contracts
| Column | Example |
|---|---|
| Contract Number | AMC-2026-001 |
| Customer Code (required) | C0001 |
| Site Name | |
| Contract Type | Comprehensive / Non-comprehensive |
| Start Date (required) | |
| End Date (required) | |
| Visits per year | 4 |
| Visit frequency | Quarterly |
| Response time promised (hours) | 24 |
| Contract Amount | |
| Tax % | |
| Payment Terms | |
| Serial numbers covered | SN-000123, SN-000124 |
| Spares included or excluded | |
| Terms | |

## Sheet 6: Technicians / Engineers
| Column | Example |
|---|---|
| Employee ID | |
| Name (required) | Amit Patil |
| Mobile (required) | |
| WhatsApp | |
| Email | |
| Home Location or City | |
| Regions covered | West |
| Skills / products handled | Pumps, Motors |
| Max visits per day | 4 |

## Sheet 7: Service Regions, Working Hours and Holidays
| Column | Example |
|---|---|
| Region Name (required) | West |
| States / Cities / Areas covered | Pune, Mumbai |
| Regional Manager | |
| Escalation person | |
| Working hours (start to end) | 09:30 to 18:00 |
| Weekly off | Sunday |
| Public holidays for the year (date and name) | 2026-01-26 Republic Day |

## Sheet 8: Standby / Loan Units (if you lend equipment)
| Column | Example |
|---|---|
| Model | |
| Serial Number | |
| Current status | Available / With customer / Under repair |

## Sheet 9: Past Service Calls (optional, last 10 to 20)
| Column | Example |
|---|---|
| Customer Code | |
| Serial Number | |
| Date Reported | |
| Problem Described | Pump not starting |
| Type | Breakdown / Installation / PM / AMC |
| Technician | |
| Spares Used | |
| Date Closed | |
| Resolution | |
| Chargeable? | Yes / No |

---

## A few questions for you
1. Do you want to message customers on WhatsApp (appointments, reminders)? Which number should it come from?
2. Should customers log in to raise requests themselves, or only your staff?
3. What are your target response times (SLA) for breakdowns, per customer or per region?
4. Do you charge for visits, spares and labour? How is the invoice raised (SAP or elsewhere)?
5. Who approves AMC contracts, and who handles escalations?
6. Do you need to track spare parts stock in the service module or only in SAP?

Please send the completed file to the person who shared this request.
