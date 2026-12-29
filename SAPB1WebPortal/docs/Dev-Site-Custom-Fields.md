# dev.local effective custom fields

Read from Frappe effective metadata on the WSL development site. Other sites may have different customizations. This lists custom fields flagged by Frappe; the installed inventory lists repository defaults. Property setters may also affect standard fields.

## Item

| Field | Label | Type | Options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|---|
| custom_development_code | Development Code (Lab Code) | Link | Item |  |  |  |  |  |
| gst_hsn_code | HSN/SAC | Link | GST HSN Code |  |  |  |  | mandatory_depends_on=eval:gst_settings.validate_hsn_code && doc.is_sales_item; fetch_from=item_group.gst_hsn_code |
| custom_procurement_type | Procurement Type | Select |  / Purchase / Manufacture |  |  |  |  |  |
| is_ineligible_for_itc | Is Ineligible for Input Tax Credit | Check |  |  |  |  |  |  |

## Operation

| Field | Label | Type | Options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|---|
| ppc_compat_section | PPC Machine Recommendation | Section Break |  |  |  |  |  |  |
| ppc_workstations | PPC Compatible Workstations | Table | PPC Operation Workstation |  |  |  |  |  |

## Production Plan

| Field | Label | Type | Options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|---|
| ppc_section | PPC Production Control | Section Break |  |  |  |  |  |  |
| ppc_auto_create_work_orders | Auto Create Draft Work Orders on Submit | Check |  |  |  |  | 1 |  |
| ppc_auto_submit_work_orders | Auto Submit Work Orders | Check |  |  |  |  | 0 |  |
| ppc_column_break |  | Column Break |  |  |  |  |  |  |
| ppc_planner | Production Planner | Link | User |  |  |  |  |  |
| ppc_priority | Priority | Select |  / Low / Medium / High / Urgent |  |  |  | Medium |  |
| ppc_last_scheduling_sync | Last Scheduling Sync | Datetime |  |  | 1 |  |  |  |

## Production Plan Item

| Field | Label | Type | Options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|---|
| ppc_machine_section | Machine Preference (from the Sales Order) | Section Break |  |  |  |  |  |  |
| ppc_preferred_workstation | Preferred Workstation | Link | Workstation |  |  |  |  |  |
| ppc_machine_preference | Machine Preference | Select |  / Recommended / Manual / No Preference |  | 1 |  |  |  |
| ppc_machine_plan | Machine Plan (JSON) | Long Text |  |  |  | 1 |  |  |

## Work Order

| Field | Label | Type | Options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|---|
| ppc_mrp_run | PPC MRP Run | Link | PPC MRP Run |  | 1 |  |  |  |
| ppc_source_documents | MRP Source Documents | Small Text |  |  | 1 |  |  |  |
| ppc_parent_work_order | Parent Work Order (MRP) | Link | Work Order |  | 1 |  |  |  |
| ppc_machine_note | Machine Plan (PPC) | Small Text |  |  | 1 |  |  |  |

## Job Card

| Field | Label | Type | Options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|---|
| ppc_production_plan | Production Plan | Link | Production Plan |  | 1 |  |  |  |
| ppc_original_start | Original Start (PPC) | Datetime |  |  | 1 |  |  |  |
| ppc_original_end | Original End (PPC) | Datetime |  |  | 1 |  |  |  |
| ppc_baseline_source | Baseline Source (PPC) | Select |  / Created / Initialized from existing schedule / Auto-scheduled |  | 1 |  |  |  |
| ppc_baseline_captured_at | Baseline Captured At (PPC) | Datetime |  |  | 1 |  |  |  |
| ppc_baseline_captured_by | Baseline Captured By (PPC) | Link | User |  | 1 |  |  |  |
| ppc_revised_start | Accepted Start (PPC) | Datetime |  |  | 1 |  |  |  |
| ppc_revised_end | Accepted End (PPC) | Datetime |  |  | 1 |  |  |  |
| ppc_schedule_revision | Schedule Revision (PPC) | Int |  |  | 1 |  | 0 |  |
| ppc_last_rescheduled_at | Last Rescheduled At (PPC) | Datetime |  |  | 1 |  |  |  |
| ppc_last_rescheduled_by | Last Rescheduled By (PPC) | Link | User |  | 1 |  |  |  |
| ppc_schedule_sync_status | Schedule Sync Status (PPC) | Select |  / Synced / Failed |  | 1 |  |  |  |

## Stock Entry

| Field | Label | Type | Options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|---|
| ewaybill | e-Waybill No. | Data |  |  | 1 |  |  | depends_on=eval: doc.docstatus === 1 && (doc.ewaybill \|\| doc.e_waybill_status !== 'Not Applicable') |
| section_break_taxes | Taxes | Section Break |  |  |  |  |  | depends_on=eval: india_compliance.is_e_waybill_applicable_for_subcontracting(doc) |
| tax_category | Tax Category | Link | Tax Category |  |  |  |  |  |
| taxes_and_charges | Taxes and Charges Template | Link | Sales Taxes and Charges Template |  |  |  |  |  |
| taxes | Estimated Taxes | Table | India Compliance Taxes and Charges |  |  |  |  |  |
| section_break_total |  | Section Break |  |  |  |  |  |  |
| total_taxes | Total Estimated Taxes | Currency |  |  | 1 |  |  |  |
| cb_grand_total |  | Column Break |  |  |  |  |  |  |
| base_grand_total | Grand Total | Currency | currency |  | 1 |  |  |  |
| section_break_ref_doc | References | Section Break |  |  |  |  |  | depends_on=eval:doc.purpose === 'Material Transfer' && doc.is_return |
| fetch_original_doc_ref | Fetch Original Document Reference | Button |  |  |  |  |  |  |
| doc_references | Original Document References | Table | Dynamic Link |  |  |  |  |  |
| tab_break_ewaybill | E-Waybill Info | Tab Break |  |  |  |  |  | depends_on=eval: india_compliance.is_e_waybill_applicable_for_subcontracting(doc) |
| section_break_addresses_contact | e-Waybill Address | Section Break |  |  |  |  |  |  |
| bill_from_address | Bill From | Link | Address |  |  |  |  |  |
| bill_from_address_display | Bill From Address | Text Editor |  |  | 1 |  |  |  |
| bill_from_gstin | Bill From GSTIN | Data |  |  | 1 |  |  | fetch_from=bill_from_address.gstin |
| bill_from_gst_category | Bill From GST Category | Data |  |  | 1 |  |  | fetch_from=bill_from_address.gst_category |
| cb_billing_address |  | Column Break |  |  |  |  |  |  |
| bill_to_address | Bill To | Link | Address |  |  |  |  |  |
| bill_to_address_display | Bill To Address | Text Editor |  |  | 1 |  |  |  |
| bill_to_gstin | Bill To GSTIN | Data |  |  | 1 |  |  | fetch_from=bill_to_address.gstin |
| bill_to_gst_category | Bill To GST Category | Data |  |  | 1 |  |  | fetch_from=bill_to_address.gst_category |
| place_of_supply | Destination of Supply | Autocomplete | 01-Jammu and Kashmir / 02-Himachal Pradesh / 03-Punjab / 04-Chandigarh / 05-Uttarakhand / 06-Haryana / 07-Delhi / 08-Rajasthan / 09-Uttar Pradesh / 10-Bihar / 11-Sikkim / 12-Arunachal Pradesh / 13-Nagaland / 14-Manipur / 15-Mizoram / 16-Tripura / 17-Meghalaya / 18-Assam / 19-West Bengal / 20-Jharkhand / 21-Odisha / 22-Chhattisgarh / 23-Madhya Pradesh / 24-Gujarat / 26-Dadra and Nagar Haveli and Daman and Diu / 27-Maharashtra / 29-Karnataka / 30-Goa / 31-Lakshadweep Islands / 32-Kerala / 33-Tamil Nadu / 34-Puducherry / 35-Andaman and Nicobar Islands / 36-Telangana / 37-Andhra Pradesh / 38-Ladakh / 96-Other Countries / 97-Other Territory |  |  |  |  |  |
| section_break_shipping_address |  | Section Break |  |  |  |  |  |  |
| ship_from_address | Ship From | Link | Address |  |  |  |  |  |
| ship_from_address_display | Ship From Address | Text Editor |  |  | 1 |  |  |  |
| cb_shipping_address |  | Column Break |  |  |  |  |  |  |
| ship_to_address | Ship To | Link | Address |  |  |  |  |  |
| ship_to_address_display | Ship To Address | Text Editor |  |  | 1 |  |  |  |
| transporter_info | Transporter Info | Section Break |  |  |  |  |  |  |
| transporter | Transporter | Link | Supplier |  |  |  |  |  |
| gst_transporter_id | GST Transporter ID | Data |  |  |  |  |  | fetch_from=transporter.gst_transporter_id |
| lr_no | Transport Receipt No | Data |  |  |  |  |  |  |
| vehicle_no | Vehicle No | Data |  |  |  |  |  |  |
| distance | Distance (in km) | Int |  |  |  |  |  |  |
| transporter_col_break |  | Column Break |  |  |  |  |  |  |
| transporter_name | Transporter Name | Small Text |  |  | 1 |  |  | fetch_from=transporter.supplier_name |
| mode_of_transport | Mode of Transport | Select |  / Road / Air / Rail / Ship |  |  |  | Road |  |
| lr_date | Transport Receipt Date | Date |  |  |  |  | Today |  |
| gst_vehicle_type | GST Vehicle Type | Select | Regular / Over Dimensional Cargo (ODC) |  |  |  | Regular | depends_on=eval:["Road", "Ship"].includes(doc.mode_of_transport); read_only_depends_on=eval: doc.mode_of_transport == 'Ship' |

## Stock Entry Detail

| Field | Label | Type | Options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|---|
| gst_hsn_code | HSN/SAC | Data |  |  |  |  |  | fetch_from=item_code.gst_hsn_code |
| taxable_value | Taxable Value | Currency | Company:company:default_currency |  | 1 |  |  |  |
| gst_details_section | GST Details | Section Break |  |  |  |  |  |  |
| igst_rate | IGST Rate | Float |  |  | 1 |  |  |  |
| cgst_rate | CGST Rate | Float |  |  | 1 |  |  |  |
| sgst_rate | SGST Rate | Float |  |  | 1 |  |  |  |
| cess_rate | CESS Rate | Float |  |  | 1 |  |  |  |
| cess_non_advol_rate | CESS Non Advol Rate | Float |  |  | 1 |  |  |  |
| cb_gst_details |  | Column Break |  |  |  |  |  |  |
| igst_amount | IGST Amount | Currency | Company:company:default_currency |  | 1 |  |  |  |
| cgst_amount | CGST Amount | Currency | Company:company:default_currency |  | 1 |  |  |  |
| sgst_amount | SGST Amount | Currency | Company:company:default_currency |  | 1 |  |  |  |
| cess_amount | CESS Amount | Currency | Company:company:default_currency |  | 1 |  |  |  |
| cess_non_advol_amount | CESS Non Advol Amount | Currency | Company:company:default_currency |  | 1 |  |  |  |
| item_tax_template | Item Tax Template | Link | Item Tax Template |  |  |  |  |  |
| gst_treatment | GST Treatment | Autocomplete | Taxable / Zero-Rated / Nil-Rated / Exempted / Non-GST |  | 1 |  |  | fetch_from=item_tax_template.gst_treatment |

## Material Request

| Field | Label | Type | Options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|---|
| ppc_mrp_run | PPC MRP Run | Link | PPC MRP Run |  | 1 |  |  |  |
| ppc_source_documents | MRP Source Documents | Small Text |  |  | 1 |  |  |  |

## Quality Inspection

| Field | Label | Type | Options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|---|
| custom_sample_in_time | Sample In Time | Time |  |  |  |  |  |  |
| custom_sample_out_time | Sample Out Time | Time |  |  |  |  |  |  |
| custom_quality_status | Quality Status | Select |  / Approved / Not Approved / Under Deviation |  |  |  |  |  |
