# Installed ERPNext DocType inventory

Source checkout ERPNext 15.78.1, Frappe 15.81.0. Field metadata is from repository JSON. Site customizations can override it. Paths are relative to the bench. Source identifiers and line numbers are recorded without copying implementation code.

## Item

JSON `apps/erpnext/erpnext/stock/doctype/item/item.json`

DocType settings `autoname=field:item_code`, `title_field=item_name`, `naming_rule=By fieldname`, `track_changes=1`, `allow_rename=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| naming_series | Series | Select / STO-ITEM-.YYYY.- | 0 | 0 | 0 |  |  |
| item_code | Item Code | Data | 1 | 0 | 0 |  |  |
| variant_of | Variant Of | Link / Item | 0 | 1 | 0 |  | depends_on=variant_of |
| item_name | Item Name | Data | 0 | 0 | 0 |  |  |
| item_group | Item Group | Link / Item Group | 1 | 0 | 0 |  |  |
| stock_uom | Default Unit of Measure | Link / UOM | 1 | 0 | 0 |  |  |
| column_break0 |  | Column Break | 0 | 0 | 0 |  |  |
| disabled | Disabled | Check | 0 | 0 | 0 | 0 |  |
| allow_alternative_item | Allow Alternative Item | Check | 0 | 0 | 0 | 0 |  |
| is_stock_item | Maintain Stock | Check | 0 | 0 | 0 | 1 | depends_on=eval:!doc.is_fixed_asset |
| include_item_in_manufacturing | Include Item In Manufacturing | Check | 0 | 0 | 0 | 1 | depends_on=eval:!doc.is_fixed_asset |
| opening_stock | Opening Stock | Float | 0 | 0 | 0 |  | depends_on=eval:(doc.__islocal&&doc.is_stock_item && !doc.has_serial_no && !doc.has_batch_no) |
| valuation_rate | Valuation Rate | Currency | 0 | 0 | 0 |  | depends_on=is_stock_item |
| standard_rate | Standard Selling Rate | Currency | 0 | 0 | 0 |  | depends_on=eval:doc.__islocal |
| is_fixed_asset | Is Fixed Asset | Check | 0 | 0 | 0 | 0 |  |
| asset_category | Asset Category | Link / Asset Category | 0 | 0 | 0 |  | depends_on=is_fixed_asset; mandatory_depends_on=is_fixed_asset |
| asset_naming_series | Asset Naming Series | Select | 0 | 0 | 0 |  | depends_on=is_fixed_asset |
| image | Image | Attach Image / image | 0 | 0 | 1 |  |  |
| section_break_11 | Description | Section Break | 0 | 0 | 0 |  |  |
| brand | Brand | Link / Brand | 0 | 0 | 0 |  |  |
| description | Description | Text Editor | 0 | 0 | 0 |  |  |
| sb_barcodes | Barcodes | Section Break | 0 | 0 | 0 |  |  |
| barcodes | Barcodes | Table / Item Barcode | 0 | 0 | 0 |  |  |
| inventory_section | Inventory | Tab Break / fa fa-truck | 0 | 0 | 0 |  | depends_on=is_stock_item |
| shelf_life_in_days | Shelf Life In Days | Int | 0 | 0 | 0 |  | mandatory_depends_on=eval:doc.has_batch_no && doc.has_expiry_date |
| end_of_life | End of Life | Date | 0 | 0 | 0 | 2099-12-31 | depends_on=is_stock_item |
| default_material_request_type | Default Material Request Type | Select / Purchase / Material Transfer / Material Issue / Manufacture / Customer Provided | 0 | 0 | 0 | Purchase |  |
| valuation_method | Valuation Method | Select /  / FIFO / Moving Average / LIFO | 0 | 0 | 0 |  | depends_on=is_stock_item |
| column_break1 |  | Column Break | 0 | 0 | 0 |  | depends_on=is_stock_item |
| warranty_period | Warranty Period (in days) | Data | 0 | 0 | 0 |  | depends_on=eval:doc.is_stock_item |
| weight_per_unit | Weight Per Unit | Float | 0 | 0 | 0 |  | depends_on=is_stock_item |
| weight_uom | Weight UOM | Link / UOM | 0 | 0 | 0 |  | depends_on=eval:doc.is_stock_item |
| reorder_section | Auto re-order | Section Break / fa fa-rss | 0 | 0 | 0 |  | depends_on=is_stock_item |
| reorder_levels | Reorder level based on Warehouse | Table / Item Reorder | 0 | 0 | 0 |  |  |
| unit_of_measure_conversion | Units of Measure | Section Break | 0 | 0 | 0 |  |  |
| uoms | UOMs | Table / UOM Conversion Detail | 0 | 0 | 0 |  |  |
| serial_nos_and_batches | Serial Nos and Batches | Section Break | 0 | 0 | 0 |  | depends_on=eval:doc.is_stock_item |
| has_batch_no | Has Batch No | Check | 0 | 0 | 0 | 0 | depends_on=eval:doc.is_stock_item |
| create_new_batch | Automatically Create New Batch | Check | 0 | 0 | 0 | 0 | depends_on=has_batch_no |
| batch_number_series | Batch Number Series | Data | 0 | 0 | 0 |  | depends_on=eval:doc.has_batch_no==1 && doc.create_new_batch==1 |
| has_expiry_date | Has Expiry Date | Check | 0 | 0 | 0 | 0 | depends_on=has_batch_no |
| retain_sample | Retain Sample | Check | 0 | 0 | 0 | 0 | depends_on=has_batch_no |
| sample_quantity | Max Sample Quantity | Int | 0 | 0 | 0 |  | depends_on=eval: (doc.retain_sample && doc.has_batch_no) |
| column_break_37 |  | Column Break | 0 | 0 | 0 |  |  |
| has_serial_no | Has Serial No | Check | 0 | 0 | 0 | 0 | depends_on=eval:doc.is_stock_item |
| serial_no_series | Serial Number Series | Data | 0 | 0 | 0 |  | depends_on=has_serial_no |
| variants_section | Variants | Tab Break | 0 | 0 | 0 |  | depends_on=eval:!doc.is_fixed_asset |
| has_variants | Has Variants | Check | 0 | 0 | 0 | 0 | depends_on=eval:!doc.variant_of |
| variant_based_on | Variant Based On | Select / Item Attribute / Manufacturer | 0 | 0 | 0 | Item Attribute | depends_on=has_variants |
| attributes | Variant Attributes | Table / Item Variant Attribute | 0 | 0 | 1 |  | depends_on=eval:(doc.has_variants \\|\\| doc.variant_of) && doc.variant_based_on==='Item Attribute'; mandatory_depends_on=eval:(doc.has_variants \\|\\| doc.variant_of) && doc.variant_based_on==='Item Attribute' |
| item_defaults | Item Defaults | Table / Item Default | 0 | 0 | 0 |  |  |
| is_purchase_item | Allow Purchase | Check | 0 | 0 | 0 | 1 |  |
| purchase_uom | Default Purchase Unit of Measure | Link / UOM | 0 | 0 | 0 |  |  |
| min_order_qty | Minimum Order Qty | Float | 0 | 0 | 0 | 0.00 | depends_on=is_stock_item |
| safety_stock | Safety Stock | Float | 0 | 0 | 0 |  |  |
| purchase_details_cb |  | Column Break | 0 | 0 | 0 |  |  |
| lead_time_days | Lead Time in days | Int | 0 | 0 | 0 |  |  |
| last_purchase_rate | Last Purchase Rate | Float | 0 | 1 | 0 |  |  |
| is_customer_provided_item | Is Customer Provided Item | Check | 0 | 0 | 0 | 0 |  |
| customer | Customer | Link / Customer | 0 | 0 | 0 |  | depends_on=eval:doc.is_customer_provided_item==1 |
| supplier_details | Supplier Details | Section Break | 0 | 0 | 0 |  | depends_on=eval:!doc.is_fixed_asset |
| delivered_by_supplier | Delivered by Supplier (Drop Ship) | Check | 0 | 0 | 0 | 0 |  |
| column_break2 |  | Column Break | 0 | 0 | 0 |  |  |
| supplier_items | Supplier Items | Table / Item Supplier | 0 | 0 | 0 |  |  |
| foreign_trade_details | Foreign Trade Details | Section Break | 0 | 0 | 0 |  |  |
| country_of_origin | Country of Origin | Link / Country | 0 | 0 | 0 |  |  |
| column_break_59 |  | Column Break | 0 | 0 | 0 |  |  |
| customs_tariff_number | Customs Tariff Number | Link / Customs Tariff Number | 0 | 0 | 0 |  |  |
| sales_details | Sales | Tab Break / fa fa-tag | 0 | 0 | 0 |  |  |
| sales_uom | Default Sales Unit of Measure | Link / UOM | 0 | 0 | 0 |  |  |
| is_sales_item | Allow Sales | Check | 0 | 0 | 0 | 1 |  |
| column_break3 |  | Column Break | 0 | 0 | 0 |  |  |
| max_discount | Max Discount (%) | Float | 0 | 0 | 0 |  |  |
| enable_deferred_revenue | Enable Deferred Revenue | Check | 0 | 0 | 0 | 0 |  |
| no_of_months | No of Months (Revenue) | Int | 0 | 0 | 0 |  | depends_on=enable_deferred_revenue |
| enable_deferred_expense | Enable Deferred Expense | Check | 0 | 0 | 0 | 0 |  |
| no_of_months_exp | No of Months (Expense) | Int | 0 | 0 | 0 |  | depends_on=enable_deferred_expense |
| customer_details | Customer Details | Section Break | 0 | 0 | 0 |  | depends_on=eval:!doc.is_fixed_asset |
| customer_items | Customer Items | Table / Item Customer Detail | 0 | 0 | 0 |  |  |
| item_tax_section_break | Tax | Tab Break / fa fa-money | 0 | 0 | 0 |  |  |
| taxes | Taxes | Table / Item Tax | 0 | 0 | 0 |  |  |
| inspection_required_before_purchase | Inspection Required before Purchase | Check | 0 | 0 | 0 | 0 |  |
| inspection_required_before_delivery | Inspection Required before Delivery | Check | 0 | 0 | 0 | 0 |  |
| quality_inspection_template | Quality Inspection Template | Link / Quality Inspection Template | 0 | 0 | 0 |  |  |
| manufacturing | Manufacturing | Tab Break / fa fa-cogs | 0 | 0 | 0 |  | depends_on=is_stock_item |
| default_bom | Default BOM | Link / BOM | 0 | 1 | 0 |  |  |
| is_sub_contracted_item | Supply Raw Materials for Purchase | Check | 0 | 0 | 0 | 0 |  |
| column_break_74 |  | Column Break | 0 | 0 | 0 |  |  |
| customer_code | Customer Code | Small Text | 0 | 0 | 1 |  |  |
| total_projected_qty | Total Projected Qty | Float | 0 | 1 | 1 |  |  |
| over_delivery_receipt_allowance | Over Delivery/Receipt Allowance (%) | Float | 0 | 0 | 0 |  | depends_on=eval:!doc.__islocal && !doc.is_fixed_asset |
| over_billing_allowance | Over Billing Allowance (%) | Float | 0 | 0 | 0 |  | depends_on=eval:!doc.__islocal && !doc.is_fixed_asset |
| auto_create_assets | Auto Create Assets on Purchase | Check | 0 | 0 | 0 | 0 | depends_on=is_fixed_asset |
| default_item_manufacturer | Default Item Manufacturer | Link / Manufacturer | 0 | 1 | 0 |  |  |
| default_manufacturer_part_no | Default Manufacturer Part No | Data | 0 | 1 | 0 |  |  |
| grant_commission | Grant Commission | Check | 0 | 0 | 0 | 1 |  |
| is_grouped_asset | Create Grouped Asset | Check | 0 | 0 | 0 | 0 | depends_on=auto_create_assets |
| allow_negative_stock | Allow Negative Stock | Check | 0 | 0 | 0 | 0 |  |
| inventory_settings_section | Inventory Settings | Section Break | 0 | 0 | 0 |  |  |
| purchasing_tab | Purchasing | Tab Break | 0 | 0 | 0 |  |  |
| quality_tab | Quality | Tab Break | 0 | 0 | 0 |  |  |
| details | Details | Tab Break / fa fa-flag | 0 | 0 | 0 |  |  |
| dashboard_tab | Dashboard | Tab Break | 0 | 0 | 0 |  |  |
| accounting | Accounting | Tab Break | 0 | 0 | 0 |  | depends_on=eval:!doc.is_fixed_asset |
| column_break_9s9o |  | Column Break | 0 | 0 | 0 |  |  |
| section_break_avcp |  | Section Break | 0 | 0 | 0 |  |  |
| deferred_accounting_section | Deferred Accounting | Section Break | 0 | 0 | 0 |  |  |

Permissions [{"create": 1, "delete": 1, "email": 1, "export": 1, "import": 1, "print": 1, "read": 1, "report": 1, "role": "Item Manager", "share": 1, "write": 1}, {"email": 1, "print": 1, "read": 1, "report": 1, "role": "Stock Manager"}, {"email": 1, "print": 1, "read": 1, "report": 1, "role": "Stock User"}, {"read": 1, "role": "Sales User"}, {"read": 1, "role": "Purchase User"}, {"read": 1, "role": "Maintenance User"}, {"read": 1, "role": "Accounts User"}, {"read": 1, "role": "Manufacturing User"}, {"email": 1, "export": 1, "print": 1, "report": 1, "role": "Desk User", "select": 1, "share": 1}].

- `apps/erpnext/erpnext/stock/doctype/item/item.py`
  - Class `DuplicateReorderRows` (L39), bases `frappe.ValidationError`.
  - Class `StockExistsForTemplate` (L43), bases `frappe.ValidationError`.
  - Class `InvalidBarcode` (L47), bases `frappe.ValidationError`.
  - Class `DataValidationError` (L51), bases `frappe.ValidationError`.
  - Class `Item` (L55), bases `Document`.
    - `onload` L154
    - `autoname` L159
    - `after_insert` L174
    - `validate` L183
    - `on_update` L223
    - `validate_description` L227
    - `validate_customer_provided_part` L232
    - `add_price` L240
    - `set_opening_stock` L260
    - `validate_fixed_asset` L298
    - `validate_retain_sample` L316
    - `clear_retain_sample` L328
    - `add_default_uom_in_conversion_factor_table` L335
    - `validate_item_tax_net_rate_range` L348
    - `update_template_tables` L359
    - `validate_conversion_factor` L379
    - `validate_item_type` L396
    - `validate_naming_series` L403
    - `check_for_active_boms` L413
    - `fill_customer_code` L421
    - `check_item_tax` L429
    - `validate_barcode` L444
    - `validate_warehouse_for_reorder` L478
    - `stock_ledger_created` L517
    - `update_item_price` L528
    - `on_trash` L546
    - `before_rename` L552
    - `after_rename` L561
    - `delete_old_bins` L595
    - `validate_duplicate_item_in_stock_reconciliation` L598
    - `validate_properties_before_merge` L627
    - `validate_duplicate_product_bundles_before_merge` L640
    - `set_last_purchase_rate` L654
    - `recalculate_bin_qty` L658
    - `update_bom_item_desc` L680
    - `validate_item_defaults` L712
    - `update_defaults_from_item_group` L720
    - `update_variants` L771
    - `validate_has_variants` L792
    - `validate_attributes_in_variants` L797
    - `validate_stock_exists_for_template_item` L866
    - `validate_variant_based_on_change` L887
    - `validate_uom` L894
    - `validate_uom_conversion_factor` L909
    - `validate_attributes` L916
    - `validate_variant_attributes` L935
    - `cant_change` L957
    - `_get_linked_submitted_documents` L997
    - `validate_auto_reorder_enabled_in_stock_settings` L1054
  - Function `convert_erpnext_to_barcodenumber` L1065
  - Function `make_item_price` L1090
  - Function `get_timeline_data` L1101
  - Function `validate_end_of_life` L1116
  - Function `validate_is_stock_item` L1129
  - Function `validate_cancelled_item` L1137
  - Function `get_last_purchase_details` L1146
  - Function `get_purchase_voucher_details` L1206
  - Function `check_stock_uom_with_bin` L1242
  - Function `get_item_defaults` L1277
  - Function `set_item_default` L1290
  - Function `get_item_details` L1306
  - Function `get_uom_conv_factor` L1318
  - Function `get_item_attribute` L1364
  - Function `update_variants` L1376
  - Function `validate_item_default_company_links` L1386
  - Function `get_asset_naming_series` L1411
  - Function `get_child_warehouses` L1418
- `apps/erpnext/erpnext/stock/doctype/item/item.js`
  - L9 `frappe.ui.form.on("Item", {`
  - L29 `frm.set_value("valuation_method", "Moving Average");`
  - L32 `frm.set_value("valuation_method", current_valuation_method);`
  - L89 `frm.add_custom_button(`
  - L99 `frm.add_custom_button(`
  - L109 `frm.add_custom_button(`
  - L137 `frm.add_custom_button(`
  - L145 `frm.add_custom_button(`
  - L153 `frm.add_custom_button(`
  - L162 `frm.add_custom_button(`
  - L169 `frm.add_custom_button(`
  - L177 `frm.add_custom_button(`
  - L210 `frm.add_custom_button(__("Duplicate"), function () {`
  - L225 `frm.set_df_property(fieldname, "read_only", stock_exists);`
  - L245 `frm.set_value("has_serial_no", 0);`
  - L246 `frm.set_value("has_batch_no", 0);`
  - L252 `frm.set_value("is_stock_item", frm.doc.is_fixed_asset ? 0 : 1);`
  - L264 `frm.set_df_property("asset_naming_series", "options", naming_series);`
  - L276 `if (!frm.doc.item_name) frm.set_value("item_name", frm.doc.item_code);`
  - L281 `frm.set_value("has_batch_no", 0);`
  - L282 `frm.set_value("create_new_batch", 0);`
  - L283 `frm.set_value("has_serial_no", 0);`
  - L292 `frappe.ui.form.on("Item Reorder", {`
  - L300 `frappe.ui.form.on("Item Customer Detail", {`
  - L302 `frappe.model.set_value(cdt, cdn, "customer_group", "");`
  - L481 `frm.set_query("default_provisional_account", "item_defaults", (doc, cdt, cdn) => {`
  - L513 `frm.add_custom_button(`
  - L917 `frappe.ui.form.on("UOM Conversion Detail", {`
  - L929 `frappe.model.set_value(cdt, cdn, "conversion_factor", r.message);`

## BOM

JSON `apps/erpnext/erpnext/manufacturing/doctype/bom/bom.json`

DocType settings `is_submittable=1`, `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| item | Item | Link / Item | 1 | 0 | 0 |  |  |
| item_name | Item Name | Data | 0 | 1 | 0 |  | fetch_from=item.item_name |
| image | Image | Attach Image / image | 0 | 1 | 1 |  | fetch_from=item.image |
| uom | Item UOM | Link / UOM | 0 | 1 | 0 |  | fetch_from=item.stock_uom |
| quantity | Quantity | Float | 1 | 0 | 0 | 1 |  |
| cb0 |  | Column Break | 0 | 0 | 0 |  |  |
| is_active | Is Active | Check | 0 | 0 | 0 | 1 |  |
| is_default | Is Default | Check | 0 | 0 | 0 | 1 |  |
| with_operations | With Operations | Check | 0 | 0 | 0 | 0 |  |
| inspection_required | Quality Inspection Required | Check | 0 | 0 | 0 | 0 |  |
| allow_alternative_item | Allow Alternative Item | Check | 0 | 0 | 0 | 0 |  |
| set_rate_of_sub_assembly_item_based_on_bom | Set rate of sub-assembly item based on BOM | Check | 0 | 0 | 0 | 1 |  |
| quality_inspection_template | Quality Inspection Template | Link / Quality Inspection Template | 0 | 0 | 0 |  | depends_on=inspection_required |
| currency_detail | Cost Configuration | Section Break | 0 | 0 | 0 |  |  |
| company | Company | Link / Company | 1 | 0 | 0 |  |  |
| transfer_material_against | Transfer Material Against | Select /  / Work Order / Job Card | 0 | 0 | 0 | Work Order | depends_on=with_operations |
| conversion_rate | Conversion Rate | Float | 1 | 0 | 0 | 1 |  |
| currency | Currency | Link / Currency | 1 | 0 | 0 |  |  |
| rm_cost_as_per | Rate Of Materials Based On | Select / Valuation Rate / Last Purchase Rate / Price List | 0 | 0 | 0 | Valuation Rate |  |
| buying_price_list | Price List | Link / Price List | 0 | 0 | 0 |  | depends_on=eval:doc.rm_cost_as_per==="Price List" |
| operations_section |  | Section Break | 0 | 0 | 0 |  | depends_on=with_operations |
| routing | Routing | Link / Routing | 0 | 0 | 0 |  | depends_on=with_operations |
| operations | Operations | Table / BOM Operation | 0 | 0 | 0 |  | depends_on=with_operations |
| materials_section | Raw Materials | Section Break | 0 | 0 | 0 |  |  |
| items | Items | Table / BOM Item | 1 | 0 | 0 |  |  |
| scrap_section | Scrap & Process Loss | Tab Break | 0 | 0 | 0 |  |  |
| scrap_items | Scrap Items | Table / BOM Scrap Item | 0 | 0 | 0 |  |  |
| costing | Costing | Tab Break | 0 | 0 | 0 |  |  |
| operating_cost | Operating Cost | Currency / currency | 0 | 1 | 0 |  |  |
| raw_material_cost | Raw Material Cost | Currency / currency | 0 | 1 | 0 |  |  |
| scrap_material_cost | Scrap Material Cost | Currency / currency | 0 | 1 | 0 |  |  |
| cb1 |  | Column Break | 0 | 0 | 0 |  |  |
| base_operating_cost | Operating Cost (Company Currency) | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| base_raw_material_cost | Raw Material Cost (Company Currency) | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| base_scrap_material_cost | Scrap Material Cost(Company Currency) | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| total_cost | Total Cost | Currency / currency | 0 | 1 | 0 |  |  |
| column_break_26 |  | Column Break | 0 | 0 | 0 |  |  |
| base_total_cost | Total Cost (Company Currency) | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| project | Project | Link / Project | 0 | 0 | 0 |  |  |
| amended_from | Amended From | Link / BOM | 0 | 1 | 0 |  |  |
| description | Item Description | Small Text | 0 | 1 | 0 |  | fetch_from=item.description |
| column_break_27 |  | Column Break | 0 | 0 | 0 |  |  |
| section_break0 | Materials Required (Exploded) | Section Break | 0 | 0 | 0 |  | depends_on=eval:!doc.__islocal |
| exploded_items | Exploded Items | Table / BOM Explosion Item | 0 | 1 | 0 |  |  |
| website_section | Website | Tab Break | 0 | 0 | 0 |  |  |
| show_in_website | Show in Website | Check | 0 | 0 | 0 | 0 |  |
| route | Route | Small Text | 0 | 0 | 0 |  |  |
| website_image | Website Image | Attach Image | 0 | 0 | 0 |  | depends_on=show_in_website |
| thumbnail | Thumbnail | Data | 0 | 1 | 0 |  |  |
| sb_web_spec | Website Specifications | Section Break | 0 | 0 | 0 |  | depends_on=show_in_website |
| web_long_description | Website Description | Text Editor | 0 | 0 | 0 |  | depends_on=show_in_website |
| show_items | Show Items | Check | 0 | 0 | 0 | 0 | depends_on=show_in_website |
| show_operations | Show Operations | Check | 0 | 0 | 0 | 0 | depends_on=eval:(doc.show_in_website && doc.with_operations) |
| section_break_21 | Operations | Tab Break | 0 | 0 | 0 |  |  |
| column_break_23 |  | Column Break | 0 | 0 | 0 |  |  |
| column_break_52 |  | Column Break | 0 | 0 | 0 |  |  |
| plc_conversion_rate | Price List Exchange Rate | Float | 0 | 0 | 0 |  | depends_on=eval:doc.rm_cost_as_per=='Price List' |
| price_list_currency | Price List Currency | Link / Currency | 0 | 1 | 0 |  | depends_on=eval:doc.rm_cost_as_per=='Price List' |
| has_variants | Has Variants | Check | 0 | 1 | 1 | 0 | fetch_from=item.has_variants |
| connections_tab | Connections | Tab Break | 0 | 0 | 0 |  |  |
| operations_section_section | Operations | Section Break | 0 | 0 | 0 |  |  |
| process_loss_section | Process Loss | Section Break | 0 | 0 | 0 |  |  |
| process_loss_percentage | % Process Loss | Percent | 0 | 0 | 0 |  |  |
| process_loss_qty | Process Loss Qty | Float | 0 | 1 | 0 |  |  |
| column_break_ssj2 |  | Column Break | 0 | 0 | 0 |  |  |
| more_info_tab | More Info | Tab Break | 0 | 0 | 0 |  |  |
| column_break_dxp7 |  | Column Break | 0 | 0 | 0 |  |  |
| quality_inspection_section_break | Quality Inspection | Section Break | 0 | 0 | 0 |  |  |
| production_item_tab | Production Item | Tab Break | 0 | 0 | 0 |  |  |
| column_break_ivyw |  | Column Break | 0 | 0 | 0 |  |  |
| scrap_items_section | Scrap Items | Section Break | 0 | 0 | 0 |  |  |
| fg_based_operating_cost | Finished Goods based Operating Cost | Check | 0 | 0 | 0 | 0 |  |
| fg_based_section_section | Finished Goods Based Operating Cost | Section Break | 0 | 0 | 0 |  | depends_on=fg_based_operating_cost |
| operating_cost_per_bom_quantity | Operating Cost Per BOM Quantity | Currency | 0 | 0 | 0 |  | depends_on=fg_based_operating_cost |
| reference_section | Reference | Section Break | 0 | 0 | 0 |  |  |
| bom_creator | BOM Creator | Link / BOM Creator | 0 | 1 | 0 |  |  |
| bom_creator_item | BOM Creator Item | Data | 0 | 1 | 0 |  |  |
| column_break_oxbz |  | Column Break | 0 | 0 | 0 |  |  |

Permissions [{"cancel": 1, "create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Manufacturing Manager", "share": 1, "submit": 1, "write": 1}, {"cancel": 1, "create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Manufacturing User", "share": 1, "submit": 1, "write": 1}].

- `apps/erpnext/erpnext/manufacturing/doctype/bom/bom.py`
  - Class `BOMRecursionError` (L24), bases `frappe.ValidationError`.
  - Class `BOMTree` (L28), bases ``.
    - `__init__` L35
    - `__create_tree` L47
    - `level_order_traversal` L63
    - `__str__` L89
    - `__repr__` L95
  - Class `BOM` (L102), bases `WebsiteGenerator`.
    - `autoname` L174
    - `get_index_for_bom` L210
    - `onload` L217
    - `set_onload_for_muulti_level_bom` L222
    - `get_next_version_index` L235
    - `validate` L254
    - `set_default_uom` L281
    - `get_context` L298
    - `on_update` L301
    - `on_submit` L305
    - `on_cancel` L309
    - `update_bom_creator_status` L318
    - `on_update_after_submit` L334
    - `get_item_det` L338
    - `get_routing` L347
    - `set_bom_material_details` L374
    - `set_bom_scrap_items_detail` L402
    - `get_bom_material_detail` L416
    - `validate_bom_currency` L459
    - `get_rm_rate` L467
    - `update_cost` L501
    - `update_parent_cost` L534
    - `get_bom_unitcost` L544
    - `manage_default_bom` L553
    - `clear_operations` L577
    - `clear_inspection` L581
    - `validate_main_item` L585
    - `validate_currency` L599
    - `update_stock_qty` L609
    - `validate_uom_is_interger` L619
    - `set_conversion_rate` L625
    - `set_plc_conversion_rate` L633
    - `validate_materials` L641
    - `check_recursion` L655
    - `traverse_tree` L689
    - `calculate_cost` L716
    - `calculate_op_cost` L735
    - `update_rate_and_time` L760
    - `calculate_rm_cost` L779
    - `calculate_sm_cost` L816
    - `calculate_exploded_cost` L837
    - `get_rm_rate_map` L850
    - `update_exploded_items` L870
    - `get_exploded_items` L875
    - `company_currency` L900
    - `add_to_cur_exploded_items` L903
    - `get_child_exploded_items` L909
    - `add_exploded_items` L954
    - `validate_bom_links` L972
    - `validate_transfer_against` L985
    - `set_routing_operations` L994
    - `validate_operations` L998
    - `get_tree_representation` L1016
    - `set_process_loss_qty` L1020
    - `validate_scrap_items` L1024
  - Function `get_bom_item_rate` L1035
  - Function `get_valuation_rate` L1070
  - Function `get_list_context` L1126
  - Function `get_bom_items_as_dict` L1131
  - Function `get_bom_items` L1230
  - Function `validate_bom_no` L1237
  - Function `get_children` L1263
  - Function `add_additional_cost` L1304
  - Function `add_non_stock_items_cost` L1321
  - Function `add_operations_cost` L1353
  - Function `get_bom_diff` L1441
  - Function `item_query` L1497
  - Function `make_variant_bom` L1548
  - Function `get_op_cost_from_sub_assemblies` L1586
  - Function `get_scrap_items_from_sub_assemblies` L1604
- `apps/erpnext/erpnext/manufacturing/doctype/bom/bom.js`
  - L6 `frappe.ui.form.on("BOM", {`
  - L13 `frm.set_query("bom_no", "items", function () {`
  - L22 `frm.set_query("source_warehouse", "items", function () {`
  - L30 `frm.set_query("item", function () {`
  - L39 `frm.set_query("project", function () {`
  - L45 `frm.set_query("item_code", "items", function (doc) {`
  - L55 `frm.set_query("bom_no", "items", function (doc, cdt, cdn) {`
  - L77 `frm.set_df_property("fg_based_operating_cost", "hidden", frm.doc.with_operations ? 1 : 0);`
  - L81 `frm.set_df_property("with_operations", "hidden", frm.doc.fg_based_operating_cost ? 1 : 0);`
  - L99 `frm.add_custom_button(__("Update Cost"), function () {`
  - L102 `frm.add_custom_button(__("Browse BOM"), function () {`
  - L111 `frm.add_custom_button(__("New Version"), function () {`
  - L118 `frm.add_custom_button(`
  - L127 `frm.add_custom_button(`
  - L137 `frm.add_custom_button(`
  - L152 `frm.add_custom_button(__("Alternate Item"), () => {`
  - L340 `this.grid.set_value("qty", 1.0, doc);`
  - L432 `frm.set_value("plc_conversion_rate", 1.0);`
  - L459 `frm.set_value("process_loss_qty", qty);`
  - L466 `this.frm.set_value("conversion_rate", 1.0);`
  - L526 `if (doc.is_default) cur_frm.set_value("is_active", 1);`
  - L605 `frappe.model.set_value("BOM Operation", item.name, {`
  - L630 `frappe.model.set_value(`
  - L636 `frappe.model.set_value("BOM Item", rm[i].name, "amount", amount);`
  - L637 `frappe.model.set_value("BOM Item", rm[i].name, "base_amount", base_amount);`
  - L638 `frappe.model.set_value(`
  - L648 `cur_frm.set_value("raw_material_cost", total_rm_cost);`
  - L649 `cur_frm.set_value("base_raw_material_cost", base_total_rm_cost);`
  - L663 `frappe.model.set_value("BOM Scrap Item", sm[i].name, "base_rate", base_rate);`
  - L664 `frappe.model.set_value("BOM Scrap Item", sm[i].name, "amount", amount);`
  - L665 `frappe.model.set_value("BOM Scrap Item", sm[i].name, "base_amount", base_amount);`
  - L671 `cur_frm.set_value("scrap_material_cost", total_sm_cost);`
  - L672 `cur_frm.set_value("base_scrap_material_cost", base_total_sm_cost);`
  - L681 `cur_frm.set_value("total_cost", total_cost);`
  - L682 `cur_frm.set_value("base_total_cost", base_total_cost);`
  - L689 `frappe.ui.form.on("BOM Operation", "operation", function (frm, cdt, cdn) {`
  - L702 `frappe.model.set_value(d.doctype, d.name, "description", data.message.description);`
  - L705 `frappe.model.set_value(d.doctype, d.name, "workstation", data.message.workstation);`
  - L711 `frappe.ui.form.on("BOM Operation", "workstation", function (frm, cdt, cdn) {`
  - L721 `frappe.model.set_value(d.doctype, d.name, "base_hour_rate", data.message.hour_rate);`
  - L722 `frappe.model.set_value(`
  - L736 `frappe.ui.form.on("BOM Item", {`
  - L742 `frappe.ui.form.on("BOM Item", "qty", function (frm, cdt, cdn) {`
  - L748 `frappe.ui.form.on("BOM Item", "item_code", function (frm, cdt, cdn) {`
  - L756 `frappe.ui.form.on("BOM Item", "sourced_by_supplier", function (frm, cdt, cdn) {`
  - L764 `frappe.ui.form.on("BOM Item", "rate", function (frm, cdt, cdn) {`
  - L772 `frappe.ui.form.on("BOM Operation", "operations_remove", function (frm) {`
  - L777 `frappe.ui.form.on("BOM Item", "items_remove", function (frm) {`
  - L809 `frappe.ui.form.on("BOM Scrap Item", {`

## BOM Item

JSON `apps/erpnext/erpnext/manufacturing/doctype/bom_item/bom_item.json`

DocType settings `istable=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| item_code | Item Code | Link / Item | 1 | 0 | 0 |  |  |
| item_name | Item Name | Data | 0 | 0 | 0 |  |  |
| operation | Item operation | Link / Operation | 0 | 0 | 0 |  | depends_on=eval:parent.with_operations == 1 |
| column_break_3 |  | Column Break | 0 | 0 | 0 |  |  |
| bom_no | BOM No | Link / BOM | 0 | 0 | 0 |  | depends_on=eval:!doc.do_not_explode |
| source_warehouse | Source Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| section_break_5 | Description | Section Break | 0 | 0 | 0 |  |  |
| description | Item Description | Text Editor | 0 | 0 | 0 |  |  |
| col_break1 |  | Column Break | 0 | 0 | 0 |  |  |
| image | Image | Attach | 0 | 0 | 1 |  | fetch_from=item_code.image |
| image_view | Image View | Image / image | 0 | 0 | 0 |  |  |
| quantity_and_rate | Quantity and Rate | Section Break | 0 | 0 | 0 |  |  |
| qty | Qty | Float | 1 | 0 | 0 |  |  |
| uom | UOM | Link / UOM | 1 | 0 | 0 |  |  |
| col_break2 |  | Column Break | 0 | 0 | 0 |  |  |
| stock_qty | Stock Qty | Float | 0 | 1 | 0 |  |  |
| stock_uom | Stock UOM | Link / UOM | 0 | 1 | 0 |  |  |
| conversion_factor | Conversion Factor | Float | 0 | 0 | 0 |  |  |
| rate_amount_section | Rate & Amount | Section Break | 0 | 0 | 0 |  |  |
| rate | Rate | Currency / currency | 1 | 0 | 0 |  | read_only_depends_on=eval:doc.is_stock_item == 1 |
| base_rate | Basic Rate (Company Currency) | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| column_break_21 |  | Column Break | 0 | 0 | 0 |  |  |
| amount | Amount | Currency / currency | 0 | 1 | 0 |  |  |
| base_amount | Amount (Company Currency) | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| section_break_18 |  | Section Break | 0 | 0 | 0 |  |  |
| qty_consumed_per_unit | Qty Consumed Per Unit | Float | 0 | 1 | 1 |  |  |
| section_break_27 |  | Section Break | 0 | 0 | 0 |  |  |
| allow_alternative_item | Allow Alternative Item | Check | 0 | 0 | 0 | 0 |  |
| include_item_in_manufacturing | Include Item In Manufacturing | Check | 0 | 0 | 0 | 0 | fetch_from=item_code.include_item_in_manufacturing |
| original_item | Original Item | Link / Item | 0 | 1 | 1 |  |  |
| has_variants | Has Variants | Check | 0 | 1 | 0 | 0 | fetch_from=item_code.has_variants |
| column_break_33 |  | Column Break | 0 | 0 | 0 |  |  |
| sourced_by_supplier | Sourced by Supplier | Check | 0 | 0 | 0 | 0 |  |
| do_not_explode | Do Not Explode | Check | 0 | 0 | 0 | 0 |  |
| is_stock_item | Is Stock Item | Check | 0 | 1 | 0 | 0 | fetch_from=item_code.is_stock_item |

Permissions [].

- `apps/erpnext/erpnext/manufacturing/doctype/bom_item/bom_item.py`
  - Class `BOMItem` (L8), bases `Document`.
- No adjacent .js file.

## BOM Operation

JSON `apps/erpnext/erpnext/manufacturing/doctype/bom_operation/bom_operation.json`

DocType settings `istable=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| operation | Operation | Link / Operation | 1 | 0 | 0 |  |  |
| workstation | Workstation | Link / Workstation | 0 | 0 | 0 |  | depends_on=eval:!doc.workstation_type |
| description | Description | Text Editor | 0 | 0 | 0 |  |  |
| col_break1 |  | Column Break | 0 | 0 | 0 |  |  |
| hour_rate | Hour Rate | Currency / currency | 0 | 0 | 0 |  |  |
| time_in_mins | Operation Time | Float | 1 | 0 | 0 |  | fetch_from=operation.total_operation_time; fetch_if_empty=1 |
| fixed_time | Fixed Time | Check | 0 | 0 | 0 | 0 |  |
| operating_cost | Operating Cost | Currency / currency | 0 | 1 | 0 |  |  |
| base_hour_rate | Base Hour Rate(Company Currency) | Currency / Company:company:default_currency | 0 | 1 | 0 |  | depends_on=eval:parent.doctype == 'BOM' |
| base_operating_cost | Operating Cost(Company Currency) | Currency / Company:company:default_currency | 0 | 1 | 0 |  | depends_on=eval:parent.doctype == 'BOM' |
| image | Image | Attach | 0 | 0 | 0 |  |  |
| batch_size | Batch Size | Int | 0 | 0 | 0 |  | fetch_from=operation.batch_size; fetch_if_empty=1 |
| sequence_id | Sequence ID | Int | 0 | 0 | 0 |  | depends_on=eval:doc.parenttype == "Routing" |
| cost_per_unit | Cost Per Unit | Float | 0 | 1 | 0 |  | depends_on=eval:doc.batch_size > 0 && doc.set_cost_based_on_bom_qty |
| base_cost_per_unit | Base Cost Per Unit | Float | 0 | 1 | 1 |  |  |
| costing_section | Costing | Section Break | 0 | 0 | 0 |  |  |
| column_break_11 |  | Column Break | 0 | 0 | 0 |  |  |
| more_information_section | More Information | Section Break | 0 | 0 | 0 |  |  |
| column_break_18 |  | Column Break | 0 | 0 | 0 |  |  |
| column_break_9 |  | Column Break | 0 | 0 | 0 |  |  |
| set_cost_based_on_bom_qty | Set Operating Cost Based On BOM Quantity | Check | 0 | 0 | 0 | 0 |  |
| workstation_type | Workstation Type | Link / Workstation Type | 0 | 0 | 0 |  |  |

Permissions [].

- `apps/erpnext/erpnext/manufacturing/doctype/bom_operation/bom_operation.py`
  - Class `BOMOperation` (L8), bases `Document`.
- No adjacent .js file.

## Operation

JSON `apps/erpnext/erpnext/manufacturing/doctype/operation/operation.json`

DocType settings `autoname=Prompt`, `naming_rule=Set by user`, `track_changes=1`, `allow_rename=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| workstation | Default Workstation | Link / Workstation | 0 | 0 | 0 |  |  |
| section_break_4 | Operation Description | Section Break | 0 | 0 | 0 |  |  |
| description | Description | Text | 0 | 0 | 0 |  |  |
| sub_operations_section | Sub Operations | Section Break | 0 | 0 | 0 |  |  |
| sub_operations |  | Table / Sub Operation | 0 | 0 | 0 |  |  |
| total_operation_time | Total Operation Time | Float | 0 | 1 | 0 |  |  |
| data_2 |  | Column Break | 0 | 0 | 0 |  |  |
| batch_size | Batch Size | Int | 0 | 0 | 0 | 1 | depends_on=create_job_card_based_on_batch_size; mandatory_depends_on=create_job_card_based_on_batch_size |
| create_job_card_based_on_batch_size | Create Job Card based on Batch Size | Check | 0 | 0 | 0 | 0 |  |
| job_card_section | Job Card | Section Break | 0 | 0 | 0 |  |  |
| column_break_6 |  | Column Break | 0 | 0 | 0 |  |  |
| is_corrective_operation | Is Corrective Operation | Check | 0 | 0 | 0 | 0 |  |
| quality_inspection_template | Quality Inspection Template | Link / Quality Inspection Template | 0 | 0 | 0 |  |  |

Permissions [{"create": 1, "delete": 1, "export": 1, "import": 1, "read": 1, "role": "Manufacturing User", "share": 1, "write": 1}, {"create": 1, "delete": 1, "export": 1, "import": 1, "read": 1, "report": 1, "role": "Manufacturing Manager", "share": 1, "write": 1}].

- `apps/erpnext/erpnext/manufacturing/doctype/operation/operation.py`
  - Class `Operation` (L10), bases `Document`.
    - `validate` L31
    - `duplicate_sub_operation` L38
    - `set_total_time` L53
- `apps/erpnext/erpnext/manufacturing/doctype/operation/operation.js`
  - L4 `frappe.ui.form.on("Operation", {`
  - L6 `frm.set_query("operation", "sub_operations", function () {`

## Workstation

JSON `apps/erpnext/erpnext/manufacturing/doctype/workstation/workstation.json`

DocType settings `autoname=field:workstation_name`, `naming_rule=By fieldname`, `track_changes=1`, `allow_rename=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| workstation_name | Workstation Name | Data | 1 | 0 | 0 |  |  |
| description | Description | Text | 0 | 0 | 0 |  |  |
| over_heads | Operating Costs | Tab Break | 0 | 0 | 0 |  |  |
| hour_rate_electricity | Electricity Cost | Currency | 0 | 0 | 0 |  |  |
| hour_rate_consumable | Consumable Cost | Currency | 0 | 0 | 0 |  |  |
| column_break_11 |  | Column Break | 0 | 0 | 0 |  |  |
| hour_rate_rent | Rent Cost | Currency | 0 | 0 | 0 |  |  |
| hour_rate_labour | Wages | Currency | 0 | 0 | 0 |  |  |
| hour_rate | Net Hour Rate | Currency | 0 | 1 | 0 |  |  |
| working_hours_section | Working Hours | Tab Break | 0 | 0 | 0 |  |  |
| working_hours | Working Hours | Table / Workstation Working Hour | 0 | 0 | 0 |  |  |
| holiday_list | Holiday List | Link / Holiday List | 0 | 0 | 0 |  |  |
| production_capacity | Job Capacity | Int | 1 | 0 | 0 | 1 |  |
| column_break_3 |  | Column Break | 0 | 0 | 0 |  |  |
| workstaion_description | Description | Tab Break | 0 | 0 | 0 |  |  |
| workstation_type | Workstation Type | Link / Workstation Type | 0 | 0 | 0 |  |  |
| section_break_11 |  | Section Break | 0 | 0 | 0 |  |  |
| plant_floor | Plant Floor | Link / Plant Floor | 0 | 0 | 0 |  |  |
| workstation_status_tab | Workstation Status | Tab Break | 0 | 0 | 0 |  |  |
| illustration_section | Status Illustration | Section Break | 0 | 0 | 0 |  |  |
| column_break_etmc |  | Column Break | 0 | 0 | 0 |  |  |
| status | Status | Select / Production / Off / Idle / Problem / Maintenance / Setup | 0 | 0 | 0 |  |  |
| column_break_glcv |  | Column Break | 0 | 0 | 0 |  |  |
| on_status_image | Active Status | Attach Image | 0 | 0 | 0 |  |  |
| off_status_image | Inactive Status | Attach Image | 0 | 0 | 0 |  |  |
| warehouse | Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| total_working_hours | Total Working Hours | Float | 0 | 0 | 0 |  |  |
| dashboard_tab | Job Cards | Tab Break | 0 | 0 | 0 |  | depends_on=eval:!doc.__islocal |
| details_tab | Details | Tab Break | 0 | 0 | 0 |  |  |
| connections_tab | Connections | Tab Break | 0 | 0 | 0 |  |  |
| workstation_dashboard | Workstation Dashboard | HTML | 0 | 0 | 0 |  |  |

Permissions [{"create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Manufacturing User", "share": 1, "write": 1}].

- `apps/erpnext/erpnext/manufacturing/doctype/workstation/workstation.py`
  - Class `WorkstationHolidayError` (L26), bases `frappe.ValidationError`.
  - Class `NotInWorkingHoursError` (L30), bases `frappe.ValidationError`.
  - Class `OverlapError` (L34), bases `frappe.ValidationError`.
  - Class `Workstation` (L38), bases `Document`.
    - `before_save` L67
    - `set_total_working_hours` L72
    - `validate_working_hours` L81
    - `set_hour_rate` L88
    - `set_data_based_on_workstation_type` L97
    - `on_update` L120
    - `validate_overlap_for_operation_timings` L124
    - `update_bom_operation` L144
    - `validate_workstation_holiday` L158
    - `start_job` L172
    - `complete_job` L180
  - Function `get_job_cards` L195
  - Function `get_status_color` L247
  - Function `get_raw_materials` L260
  - Function `get_time_logs` L284
  - Function `get_default_holiday_list` L308
  - Function `check_if_within_operating_hours` L314
  - Function `is_within_operating_hours` L323
  - Function `check_workstation_for_holiday` L346
  - Function `get_workstations` L369
- `apps/erpnext/erpnext/manufacturing/doctype/workstation/workstation.js`
  - L4 `frappe.ui.form.on("Workstation", {`
  - L35 `cur_frm.set_value("holiday_list", r.message);`
  - L44 `frm.call({`
  - L172 `this.frm.call({`
  - L220 `this.frm.call({`

## Production Plan

JSON `apps/erpnext/erpnext/manufacturing/doctype/production_plan/production_plan.json`

DocType settings `is_submittable=1`, `autoname=naming_series:`, `naming_rule=By "Naming Series" field`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| naming_series | Naming Series | Select / MFG-PP-.YYYY.- | 1 | 0 | 0 |  |  |
| company | Company | Link / Company | 1 | 0 | 0 |  |  |
| get_items_from | Get Items From | Select /  / Sales Order / Material Request | 0 | 0 | 0 |  |  |
| column_break1 |  | Column Break | 0 | 0 | 0 |  |  |
| posting_date | Posting Date | Date | 1 | 0 | 0 | Today |  |
| filters | Filters | Section Break | 0 | 0 | 0 |  | depends_on=eval: doc.get_items_from |
| item_code | Item Code | Link / Item | 0 | 0 | 0 |  |  |
| customer | Customer | Link / Customer | 0 | 0 | 0 |  | depends_on=eval: doc.get_items_from == "Sales Order" |
| warehouse | Warehouse | Link / Warehouse | 0 | 0 | 0 |  | depends_on=eval: doc.get_items_from == "Material Request" |
| project | Project | Link / Project | 0 | 0 | 0 |  | depends_on=eval: doc.get_items_from == "Sales Order" |
| column_break2 |  | Column Break | 0 | 0 | 0 |  |  |
| from_date | From Date | Date | 0 | 0 | 0 |  |  |
| to_date | To Date | Date | 0 | 0 | 0 |  |  |
| sales_orders_detail | Sales Orders | Section Break | 0 | 0 | 0 |  | depends_on=eval: doc.get_items_from == "Sales Order" |
| get_sales_orders | Get Sales Orders | Button | 0 | 0 | 0 |  |  |
| sales_orders | Sales Orders | Table / Production Plan Sales Order | 0 | 0 | 0 |  |  |
| material_request_detail | Material Request Detail | Section Break | 0 | 0 | 0 |  | depends_on=eval: doc.get_items_from == "Material Request" |
| get_material_request | Get Material Request | Button | 0 | 0 | 0 |  |  |
| material_requests | Material Requests | Table / Production Plan Material Request | 0 | 0 | 0 |  |  |
| select_items_to_manufacture_section | Select Items to Manufacture | Section Break | 0 | 0 | 0 |  |  |
| get_items | Get Finished Goods for Manufacture | Button | 0 | 0 | 0 |  | depends_on=eval:doc.get_items_from && doc.docstatus == 0 |
| po_items | Assembly Items | Table / Production Plan Item | 1 | 0 | 0 |  |  |
| material_request_planning | Material Request Planning | Section Break | 0 | 0 | 0 |  |  |
| include_non_stock_items | Include Non Stock Items | Check | 0 | 0 | 0 | 1 |  |
| include_subcontracted_items | Include Subcontracted Items | Check | 0 | 0 | 0 | 1 |  |
| ignore_existing_ordered_qty | Ignore Available Stock | Check | 0 | 0 | 0 | 0 |  |
| column_break_25 |  | Column Break | 0 | 0 | 0 |  |  |
| download_materials_required | Download Required Materials | Button | 0 | 0 | 0 |  | depends_on=eval:!doc.__islocal |
| get_items_for_mr | Get Raw Materials for Purchase | Button | 0 | 0 | 0 |  |  |
| section_break_27 |  | Section Break | 0 | 0 | 0 |  |  |
| mr_items | Raw Materials | Table / Material Request Plan Item | 0 | 0 | 0 |  |  |
| other_details | Other Details | Section Break | 0 | 0 | 0 |  |  |
| total_planned_qty | Total Planned Qty | Float | 0 | 1 | 0 | 0 |  |
| total_produced_qty | Total Produced Qty | Float | 0 | 1 | 0 | 0 |  |
| column_break_32 |  | Column Break | 0 | 0 | 0 |  |  |
| status | Status | Select /  / Draft / Submitted / Not Started / In Process / Completed / Closed / Cancelled / Material Requested | 0 | 1 | 0 | Draft |  |
| amended_from | Amended From | Link / Production Plan | 0 | 1 | 0 |  |  |
| for_warehouse | Raw Materials Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| warehouses | Warehouses | Table MultiSelect / Production Plan Material Request Warehouse | 0 | 1 | 1 |  |  |
| sales_order_status | Sales Order Status | Select /  / To Deliver and Bill / To Bill / To Deliver | 0 | 0 | 0 |  | depends_on=eval: doc.get_items_from == "Sales Order" |
| include_safety_stock | Include Safety Stock in Required Qty Calculation | Check | 0 | 0 | 0 | 0 |  |
| combine_items | Consolidate Sales Order Items | Check | 0 | 0 | 0 | 0 | depends_on=eval:doc.get_items_from == 'Sales Order' |
| section_break_25 |  | Section Break | 0 | 0 | 0 |  |  |
| prod_plan_references | Production Plan Item Reference | Table / Production Plan Item Reference | 0 | 0 | 1 |  |  |
| section_break_24 | Sub Assembly Items | Section Break | 0 | 0 | 0 |  |  |
| sub_assembly_items |  | Table / Production Plan Sub Assembly Item | 0 | 0 | 0 |  |  |
| get_sub_assembly_items | Get Sub Assembly Items | Button | 0 | 0 | 0 |  | depends_on=eval:doc.po_items && doc.po_items.length && doc.docstatus == 0 |
| from_delivery_date | From Delivery Date | Date | 0 | 0 | 0 |  |  |
| to_delivery_date | To Delivery Date | Date | 0 | 0 | 0 |  |  |
| combine_sub_items | Consolidate Sub Assembly Items | Check | 0 | 0 | 0 | 0 |  |
| transfer_materials | Get Raw Materials for Transfer | Button | 0 | 0 | 0 |  |  |
| download_materials_request_plan_section_section | Preview Required Materials | Section Break | 0 | 0 | 0 |  |  |
| skip_available_sub_assembly_item | Skip Available Sub Assembly Items | Check | 0 | 0 | 0 | 0 |  |
| section_break_ucc4 |  | Column Break | 0 | 0 | 0 |  |  |
| section_break_g4ip |  | Section Break | 0 | 0 | 0 |  |  |
| column_break_igxl |  | Column Break | 0 | 0 | 0 |  |  |
| sub_assembly_warehouse | Sub Assembly Warehouse | Link / Warehouse | 0 | 0 | 0 |  | mandatory_depends_on=eval:doc.skip_available_sub_assembly_item === 1 |
| consider_minimum_order_qty | Consider Minimum Order Qty | Check | 0 | 0 | 0 | 0 |  |

Permissions [{"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "role": "Manufacturing User", "share": 1, "submit": 1, "write": 1}].

- `apps/erpnext/erpnext/manufacturing/doctype/production_plan/production_plan.py`
  - Class `ProductionPlan` (L36), bases `Document`.
    - `validate` L111
    - `validate_material_request_type` L120
    - `validate_sales_orders` L126
    - `set_pending_qty_in_row_without_reference` L154
    - `calculate_total_planned_qty` L163
    - `validate_data` L168
    - `_rename_temporary_references` L178
    - `get_open_sales_orders` L191
    - `add_so_in_table` L200
    - `get_pending_material_requests` L216
    - `add_mr_in_table` L261
    - `combine_so_items` L272
    - `get_items` L297
    - `get_so_mr_list` L305
    - `get_bom_item_condition` L310
    - `get_so_items` L322
    - `get_mr_items` L409
    - `add_items` L455
    - `add_pp_ref` L521
    - `calculate_total_produced_qty` L534
    - `update_produced_pending_qty` L541
    - `on_submit` L552
    - `on_cancel` L556
    - `update_sales_order` L562
    - `get_so_wise_planned_qty` L580
    - `update_bin_qty` L599
    - `delete_draft_work_order` L612
    - `set_status` L619
    - `update_ordered_status` L642
    - `update_requested_status` L651
    - `get_production_items` L663
    - `make_work_order` L711
    - `make_work_order_for_finished_goods` L727
    - `make_work_order_for_subassembly_items` L739
    - `prepare_data_for_sub_assembly_items` L766
    - `make_subcontracted_purchase_order` L791
    - `show_list_created_message` L828
    - `create_work_order` L837
    - `make_material_request` L862
    - `get_sub_assembly_items` L933
    - `set_sub_assembly_items_based_on_level` L987
    - `set_default_supplier_for_subcontracting_order` L1002
    - `combine_subassembly_items` L1028
    - `all_items_completed` L1059
  - Function `download_raw_materials` L1079
  - Function `get_exploded_items` L1156
  - Function `get_uom_conversion_factor` L1205
  - Function `get_subitems` L1211
  - Function `get_material_request_items` L1293
  - Function `get_sales_orders` L1373
  - Function `get_bin_details` L1443
  - Function `get_so_details` L1478
  - Function `get_warehouse_list` L1484
  - Function `get_items_for_material_requests` L1501
  - Function `get_materials_from_other_locations` L1689
  - Function `get_item_data` L1745
  - Function `get_sub_assembly_items` L1755
  - Function `set_default_warehouses` L1823
  - Function `get_reserved_qty_for_production_plan` L1829
  - Function `get_non_completed_production_plans` L1873
  - Function `get_raw_materials_of_sub_assembly_items` L1891
  - Function `sales_order_query` L1970
  - Function `get_reserved_qty_for_sub_assembly` L2006
- `apps/erpnext/erpnext/manufacturing/doctype/production_plan/production_plan.js`
  - L4 `frappe.ui.form.on("Production Plan", {`
  - L22 `frm.set_query("sales_order", "sales_orders", () => {`
  - L31 `frm.set_query("for_warehouse", function (doc) {`
  - L40 `frm.set_query("sub_assembly_warehouse", function (doc) {`
  - L48 `frm.set_query("material_request", "material_requests", function () {`
  - L58 `frm.set_query("item_code", "po_items", (doc, cdt, cdn) => {`
  - L67 `frm.set_query("bom_no", "po_items", (doc, cdt, cdn) => {`
  - L77 `frm.set_query("warehouse", "mr_items", (doc) => {`
  - L85 `frm.set_query("warehouse", "po_items", (doc) => {`
  - L98 `frm.add_custom_button(`
  - L110 `frm.add_custom_button(`
  - L118 `frm.add_custom_button(`
  - L130 `frm.add_custom_button(`
  - L144 `frm.add_custom_button(`
  - L363 `frm.set_value("consider_minimum_order_qty", 0);`
  - L415 `frm.set_value("mr_items", []);`
  - L505 `frappe.ui.form.on("Production Plan Item", {`
  - L516 `frappe.model.set_value(cdt, cdn, key, r.message[key]);`
  - L524 `frappe.ui.form.on("Material Request Plan Item", {`
  - L539 `frappe.model.set_value(cdt, cdn, {`
  - L553 `frappe.model.set_value(cdt, cdn, "from_warehouse", "");`
  - L558 `frappe.ui.form.on("Production Plan Sales Order", {`
  - L567 `frm.call({`
  - L579 `frappe.model.set_value(cdt, cdn, "sales_order_date", transaction_date);`
  - L580 `frappe.model.set_value(cdt, cdn, "customer", customer);`
  - L581 `frappe.model.set_value(cdt, cdn, "grand_total", grand_total);`
  - L590 `frappe.ui.form.on("Production Plan Sub Assembly Item", {`
  - L610 `frappe.model.set_value(cdt, cdn, "actual_qty", r.message[0].actual_qty);`

## Production Plan Item

JSON `apps/erpnext/erpnext/manufacturing/doctype/production_plan_item/production_plan_item.json`

DocType settings `istable=1`, `autoname=hash`, `naming_rule=Random`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| include_exploded_items | Include Exploded Items | Check | 0 | 0 | 0 | 1 |  |
| item_code | Item Code | Link / Item | 1 | 0 | 0 |  |  |
| bom_no | BOM No | Link / BOM | 1 | 0 | 0 |  |  |
| planned_qty | Planned Qty | Float | 1 | 0 | 0 |  |  |
| column_break_6 |  | Column Break | 0 | 0 | 0 |  |  |
| warehouse | Finished Goods Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| planned_start_date | Planned Start Date | Datetime | 1 | 0 | 0 | Today |  |
| section_break_9 | Quantity and Description | Section Break | 0 | 0 | 0 |  |  |
| pending_qty | Pending Qty | Float | 0 | 1 | 0 | 0 |  |
| ordered_qty | Ordered Qty | Float | 0 | 1 | 0 | 0 |  |
| produced_qty | Produced Qty | Float | 0 | 1 | 0 | 0 |  |
| column_break_17 |  | Column Break | 0 | 0 | 0 |  |  |
| description | Description | Text Editor | 0 | 1 | 0 |  |  |
| stock_uom | UOM | Link / UOM | 1 | 1 | 0 |  |  |
| reference_section | Reference | Section Break | 0 | 0 | 0 |  |  |
| sales_order | Sales Order | Link / Sales Order | 0 | 1 | 0 |  |  |
| sales_order_item | Sales Order Item | Data | 0 | 0 | 1 |  |  |
| column_break_19 |  | Column Break | 0 | 0 | 0 |  |  |
| material_request | Material Request | Link / Material Request | 0 | 1 | 0 |  |  |
| material_request_item | material_request_item | Data | 0 | 0 | 1 |  |  |
| product_bundle_item | Product Bundle Item | Link / Item | 0 | 1 | 0 |  |  |
| item_reference | Item Reference | Data | 0 | 0 | 1 |  |  |
| temporary_name | temporary name | Data | 0 | 0 | 1 |  |  |

Permissions [].

- `apps/erpnext/erpnext/manufacturing/doctype/production_plan_item/production_plan_item.py`
  - Class `ProductionPlanItem` (L8), bases `Document`.
- No adjacent .js file.

## Work Order

JSON `apps/erpnext/erpnext/manufacturing/doctype/work_order/work_order.json`

DocType settings `is_submittable=1`, `autoname=naming_series:`, `title_field=production_item`, `naming_rule=By "Naming Series" field`, `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| item | Production Item | Tab Break / fa fa-gift | 0 | 0 | 0 |  |  |
| naming_series | Series | Select / MFG-WO-.YYYY.- | 1 | 0 | 0 |  |  |
| status | Status | Select /  / Draft / Submitted / Not Started / In Process / Completed / Stopped / Closed / Cancelled | 1 | 1 | 0 | Draft | depends_on=eval:!doc.__islocal |
| production_item | Item To Manufacture | Link / Item | 1 | 0 | 0 |  |  |
| item_name | Item Name | Data | 0 | 1 | 0 |  | depends_on=eval:doc.production_item; fetch_from=production_item.item_name; fetch_if_empty=1 |
| image | Image | Attach Image / image | 0 | 1 | 1 |  | fetch_from=production_item.image |
| bom_no | BOM No | Link / BOM | 1 | 0 | 0 |  |  |
| allow_alternative_item | Allow Alternative Item | Check | 0 | 0 | 0 | 0 |  |
| use_multi_level_bom | Use Multi-Level BOM | Check | 0 | 0 | 0 | 1 |  |
| skip_transfer | Skip Material Transfer to WIP Warehouse | Check | 0 | 0 | 0 | 0 |  |
| column_break1 |  | Column Break | 0 | 0 | 0 |  |  |
| company | Company | Link / Company | 1 | 0 | 0 |  |  |
| qty | Qty To Manufacture | Float | 1 | 0 | 0 | 1.0 |  |
| material_transferred_for_manufacturing | Material Transferred for Manufacturing | Float | 0 | 1 | 0 | 0 | depends_on=eval:doc.docstatus==1 && doc.skip_transfer==0 |
| produced_qty | Manufactured Qty | Float | 0 | 1 | 0 | 0 | depends_on=eval:doc.docstatus==1 |
| sales_order | Sales Order | Link / Sales Order | 0 | 0 | 0 |  |  |
| project | Project | Link / Project | 0 | 0 | 0 |  |  |
| from_wip_warehouse | Backflush Raw Materials From Work-in-Progress Warehouse | Check | 0 | 0 | 0 | 0 | depends_on=skip_transfer |
| warehouses | Warehouse | Section Break / fa fa-building | 0 | 0 | 0 |  |  |
| wip_warehouse | Work-in-Progress Warehouse | Link / Warehouse | 0 | 0 | 0 |  | mandatory_depends_on=eval:!doc.skip_transfer \\|\\| doc.from_wip_warehouse |
| fg_warehouse | Target Warehouse | Link / Warehouse | 1 | 0 | 0 |  |  |
| column_break_12 |  | Column Break | 0 | 0 | 0 |  |  |
| scrap_warehouse | Scrap Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| required_items_section | Required Items | Section Break | 0 | 0 | 0 |  |  |
| required_items | Required Items | Table / Work Order Item | 0 | 0 | 0 |  |  |
| time | Time | Section Break / fa fa-time | 0 | 0 | 0 |  |  |
| planned_start_date | Planned Start Date | Datetime | 1 | 0 | 0 | now |  |
| actual_start_date | Actual Start Date | Datetime | 0 | 0 | 0 |  | read_only_depends_on=eval:doc.operations && doc.operations.length > 0 |
| column_break_13 |  | Column Break | 0 | 0 | 0 |  |  |
| planned_end_date | Planned End Date | Datetime | 0 | 0 | 0 |  | read_only_depends_on=eval:doc.operations && doc.operations.length > 0 |
| actual_end_date | Actual End Date | Datetime | 0 | 0 | 0 |  | read_only_depends_on=eval:doc.operations && doc.operations.length > 0 |
| expected_delivery_date | Expected Delivery Date | Date | 0 | 0 | 0 |  |  |
| operations_section | Operations | Section Break / fa fa-wrench | 0 | 0 | 0 |  |  |
| transfer_material_against | Transfer Material Against | Select /  / Work Order / Job Card | 0 | 0 | 0 |  | depends_on=operations; fetch_from=bom_no.transfer_material_against; fetch_if_empty=1 |
| operations | Operations | Table / Work Order Operation | 0 | 0 | 0 |  |  |
| section_break_22 | Operation Cost | Section Break | 0 | 0 | 0 |  | depends_on=operations |
| planned_operating_cost | Planned Operating Cost | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| actual_operating_cost | Actual Operating Cost | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| additional_operating_cost | Additional Operating Cost | Currency / Company:company:default_currency | 0 | 0 | 0 |  |  |
| column_break_24 |  | Column Break | 0 | 0 | 0 |  |  |
| total_operating_cost | Total Operating Cost | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| more_info | More Info | Tab Break / fa fa-file-text | 0 | 0 | 0 |  |  |
| description | Item Description | Small Text | 0 | 1 | 0 |  |  |
| stock_uom | Stock UOM | Link / UOM | 0 | 1 | 0 |  | fetch_from=production_item.stock_uom; fetch_if_empty=1 |
| column_break2 |  | Column Break | 0 | 0 | 0 |  |  |
| material_request | Material Request | Link / Material Request | 0 | 0 | 0 |  |  |
| material_request_item | Material Request Item | Data | 0 | 1 | 1 |  |  |
| sales_order_item | Sales Order Item | Data | 0 | 1 | 1 |  |  |
| production_plan | Production Plan | Link / Production Plan | 0 | 1 | 0 |  |  |
| production_plan_item | Production Plan Item | Data | 0 | 1 | 0 |  |  |
| product_bundle_item | Product Bundle Item | Link / Item | 0 | 1 | 0 |  |  |
| amended_from | Amended From | Link / Work Order | 0 | 1 | 0 |  |  |
| settings_section |  | Section Break | 0 | 0 | 0 |  |  |
| column_break_18 |  | Column Break | 0 | 0 | 0 |  |  |
| update_consumed_material_cost_in_project | Update Consumed Material Cost In Project | Check | 0 | 0 | 0 | 1 |  |
| source_warehouse | Source Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| lead_time | Lead Time | Float | 0 | 1 | 0 |  |  |
| serial_no_and_batch_for_finished_good_section | Serial No and Batch for Finished Good | Section Break | 0 | 0 | 0 |  | depends_on=eval:!doc.__islocal |
| column_break_17 |  | Column Break | 0 | 0 | 0 |  |  |
| has_serial_no | Has Serial No | Check | 0 | 1 | 0 | 0 | fetch_from=production_item.has_serial_no |
| has_batch_no | Has Batch No | Check | 0 | 1 | 0 | 0 | fetch_from=production_item.has_batch_no |
| batch_size | Batch Size | Float | 0 | 0 | 0 | 0 | depends_on=has_batch_no |
| corrective_operation_cost | Corrective Operation Cost | Currency | 0 | 1 | 0 |  |  |
| production_plan_sub_assembly_item | Production Plan Sub-assembly Item | Data | 0 | 1 | 0 |  |  |
| process_loss_qty | Process Loss Qty | Float | 0 | 1 | 0 |  | depends_on=eval: doc.process_loss_qty |
| connections_tab | Connections | Tab Break | 0 | 0 | 0 |  |  |
| work_order_configuration | Configuration | Tab Break | 0 | 0 | 0 |  |  |
| materials_and_operations_tab | Operations | Tab Break | 0 | 0 | 0 |  |  |
| section_break_ndpq |  | Section Break | 0 | 0 | 0 |  |  |
| disassembled_qty | Disassembled Qty | Float | 0 | 1 | 0 |  | depends_on=eval:doc.docstatus==1 |

Permissions [{"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "export": 1, "import": 1, "print": 1, "read": 1, "report": 1, "role": "Manufacturing User", "share": 1, "submit": 1, "write": 1}, {"read": 1, "report": 1, "role": "Stock User"}].

- `apps/erpnext/erpnext/manufacturing/doctype/work_order/work_order.py`
  - Class `OverProductionError` (L42), bases `frappe.ValidationError`.
  - Class `CapacityError` (L46), bases `frappe.ValidationError`.
  - Class `StockOverProductionError` (L50), bases `frappe.ValidationError`.
  - Class `OperationTooLongError` (L54), bases `frappe.ValidationError`.
  - Class `ItemHasVariantError` (L58), bases `frappe.ValidationError`.
  - Class `SerialNoQtyError` (L62), bases `frappe.ValidationError`.
  - Class `WorkOrder` (L66), bases `Document`.
    - `onload` L142
    - `validate` L148
    - `validate_operations_sequence` L173
    - `set_warehouses` L197
    - `reset_use_multi_level_bom` L202
    - `validate_workstation_type` L210
    - `validate_sales_order` L222
    - `check_sales_order_on_hold_or_close` L270
    - `set_default_warehouse` L275
    - `check_wip_warehouse_skip` L281
    - `validate_warehouse_belongs_to_company` L285
    - `calculate_operating_cost` L294
    - `validate_work_order_against_so` L315
    - `update_status` L352
    - `get_status` L364
    - `update_work_order_qty` L393
    - `update_disassembled_qty` L435
    - `get_transferred_or_manufactured_qty` L447
    - `set_process_loss_qty` L460
    - `update_production_plan_status` L472
    - `before_submit` L492
    - `on_submit` L495
    - `on_cancel` L514
    - `create_serial_no_batch_no` L532
    - `create_batch_for_finished_good` L549
    - `delete_auto_created_batch_and_serial_no` L587
    - `make_serial_nos` L594
    - `create_job_card` L659
    - `prepare_data_for_job_card` L676
    - `set_operation_start_end_time` L702
    - `validate_cancel` L730
    - `update_planned_qty` L747
    - `set_produced_qty_for_sub_assembly_item` L769
    - `update_ordered_qty` L791
    - `update_work_order_qty_in_so` L825
    - `update_work_order_qty_in_combined_so` L859
    - `update_completed_qty_in_material_request` L886
    - `set_work_order_operations` L892
    - `calculate_time` L945
    - `get_holidays` L952
    - `update_operation_status` L974
    - `set_actual_dates` L994
    - `set_lead_time` L1022
    - `delete_job_card` L1026
    - `validate_production_item` L1030
    - `validate_qty` L1037
    - `validate_transfer_against` L1086
    - `validate_operation_time` L1098
    - `update_required_items` L1103
    - `update_reserved_qty_for_production` L1119
    - `get_items_and_operations_from_bom` L1127
    - `set_available_qty` L1133
    - `set_required_items` L1141
    - `update_transferred_qty_for_required_items` L1185
    - `update_returned_qty` L1215
    - `update_consumed_qty_for_required_items` L1243
    - `make_bom` L1273
  - Function `get_bom_operations` L1301
  - Function `get_item_details` L1309
  - Function `make_work_order` L1370
  - Function `add_variant_item` L1392
  - Function `get_template_rm_item` L1440
  - Function `check_if_scrap_warehouse_mandatory` L1447
  - Function `set_work_order_ops` L1459
  - Function `make_stock_entry` L1466
  - Function `get_default_warehouse` L1514
  - Function `stop_unstop` L1525
  - Function `query_sales_order` L1546
  - Function `make_job_card` L1563
  - Function `close_work_order` L1579
  - Function `split_qty_based_on_batch_size` L1606
  - Function `get_serial_nos_for_job_card` L1622
  - Function `get_serial_nos_for_work_order` L1639
  - Function `validate_operation_data` L1654
  - Function `create_job_card` L1672
  - Function `get_work_order_operation_data` L1713
  - Function `create_pick_list` L1720
  - Function `get_reserved_qty_for_production` L1764
  - Function `make_stock_return_entry` L1811
- `apps/erpnext/erpnext/manufacturing/doctype/work_order/work_order.js`
  - L4 `frappe.ui.form.on("Work Order", {`
  - L15 `frm.set_query("wip_warehouse", function () {`
  - L23 `frm.set_query("source_warehouse", function () {`
  - L31 `frm.set_query("source_warehouse", "required_items", function () {`
  - L39 `frm.set_query("sales_order", function () {`
  - L47 `frm.set_query("fg_warehouse", function () {`
  - L56 `frm.set_query("scrap_warehouse", function () {`
  - L66 `frm.set_query("bom_no", function () {`
  - L78 `frm.set_query("production_item", function () {`
  - L88 `frm.set_query("project", function () {`
  - L94 `frm.set_query("operation", "required_items", function () {`
  - L104 `frm.set_query("sales_order", function () {`
  - L141 `frm.set_value({`
  - L165 `frm.add_custom_button(__("Alternate Item"), () => {`
  - L210 `frm.add_custom_button(__("Create Job Card"), () => {`
  - L219 `frm.add_custom_button(`
  - L234 `frm.add_custom_button(`
  - L243 `frm.trigger("add_custom_button_to_return_components");`
  - L247 `add_custom_button_to_return_components: function (frm) {`
  - L254 `frm.add_custom_button(__("Return Components"), function () {`
  - L513 `frm.set_value("sales_order", "");`
  - L527 `frm.set_value(field, r.message[field]);`
  - L548 `return frm.call({`
  - L581 `frappe.ui.form.on("Work Order Item", {`
  - L597 `frappe.model.set_value(`
  - L620 `frappe.model.set_value(cdt, cdn, {`
  - L635 `frappe.ui.form.on("Work Order Operation", {`
  - L646 `frappe.model.set_value(d.doctype, d.name, "hour_rate", data.message.hour_rate);`
  - L664 `frm.add_custom_button(`
  - L677 `frm.add_custom_button(`
  - L685 `frm.add_custom_button(`
  - L703 `frm.add_custom_button(__("Create Pick List"), function () {`
  - L706 `var start_btn = frm.add_custom_button(__("Start"), function () {`
  - L730 `var consumption_btn = frm.add_custom_button(`
  - L751 `let finish_btn = frm.add_custom_button(__("Finish"), function () {`
  - L766 `frm.add_custom_button(__("Finish"), function () {`
  - L775 `let finish_btn = frm.add_custom_button(__("Finish"), function () {`
  - L790 `frappe.model.set_value(`
  - L804 `frm.set_value("total_operating_cost", flt(frm.doc.additional_operating_cost) + variable_cost);`
  - L813 `frm.set_value("wip_warehouse", r.message.wip_warehouse);`
  - L814 `frm.set_value("fg_warehouse", r.message.fg_warehouse);`
  - L815 `frm.set_value("scrap_warehouse", r.message.scrap_warehouse);`
  - L858 `frm.qty_prompt.set_value("qty", max - frm.doc.process_loss_qty);`
  - L860 `frm.qty_prompt.set_value("qty", max);`
  - L970 `frm.set_value("status", r.message);`

## Work Order Item

JSON `apps/erpnext/erpnext/manufacturing/doctype/work_order_item/work_order_item.json`

DocType settings `istable=1`, `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| operation | Operation | Link / Operation | 0 | 0 | 0 |  |  |
| item_code | Item Code | Link / Item | 0 | 0 | 0 |  |  |
| source_warehouse | Source Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| column_break_3 |  | Column Break | 0 | 0 | 0 |  |  |
| item_name | Item Name | Data | 0 | 1 | 0 |  |  |
| description | Description | Text | 0 | 1 | 0 |  |  |
| qty_section | Qty | Section Break | 0 | 0 | 0 |  |  |
| required_qty | Required Qty | Float | 0 | 0 | 0 |  |  |
| transferred_qty | Transferred Qty | Float | 0 | 1 | 0 |  | depends_on=eval:!parent.skip_transfer |
| allow_alternative_item | Allow Alternative Item | Check | 0 | 0 | 0 | 0 |  |
| include_item_in_manufacturing | Include Item In Manufacturing | Check | 0 | 0 | 0 | 0 |  |
| column_break_11 |  | Column Break | 0 | 0 | 0 |  |  |
| consumed_qty | Consumed Qty | Float | 0 | 1 | 0 |  | depends_on=eval:!parent.skip_transfer |
| available_qty_at_source_warehouse | Available Qty at Source Warehouse | Float | 0 | 1 | 0 |  |  |
| available_qty_at_wip_warehouse | Available Qty at WIP Warehouse | Float | 0 | 1 | 0 |  |  |
| rate | Rate | Currency | 0 | 1 | 0 |  |  |
| amount | Amount | Currency | 0 | 1 | 0 |  |  |
| returned_qty | Returned Qty  | Float | 0 | 1 | 0 |  |  |
| stock_uom | Stock UOM | Link / UOM | 0 | 1 | 0 |  | fetch_from=item_code.stock_uom |

Permissions [].

- `apps/erpnext/erpnext/manufacturing/doctype/work_order_item/work_order_item.py`
  - Class `WorkOrderItem` (L9), bases `Document`.
  - Function `on_doctype_update` L43
- No adjacent .js file.

## Work Order Operation

JSON `apps/erpnext/erpnext/manufacturing/doctype/work_order_operation/work_order_operation.json`

DocType settings `istable=1`, `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| details |  | Section Break | 0 | 0 | 0 |  |  |
| operation | Operation | Link / Operation | 1 | 0 | 0 |  |  |
| bom | BOM | Link / BOM | 0 | 0 | 0 |  |  |
| description | Operation Description | Text Editor | 0 | 0 | 0 |  |  |
| completed_qty | Completed Qty | Float | 0 | 0 | 0 |  |  |
| status | Status | Select / Pending / Work in Progress / Completed | 0 | 0 | 0 | Pending |  |
| workstation | Workstation | Link / Workstation | 0 | 0 | 0 |  |  |
| estimated_time_and_cost | Estimated Time and Cost | Section Break | 0 | 0 | 0 |  |  |
| planned_start_time | Planned Start Time | Datetime | 0 | 1 | 0 |  |  |
| planned_end_time | Planned End Time | Datetime | 0 | 1 | 0 |  |  |
| column_break_10 |  | Column Break | 0 | 0 | 0 |  |  |
| time_in_mins | Time | Float | 1 | 0 | 0 |  |  |
| hour_rate | Hour Rate | Float | 0 | 1 | 0 |  |  |
| planned_operating_cost | Planned Operating Cost | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| section_break_9 | Actual Time and Cost | Section Break | 0 | 0 | 0 |  |  |
| actual_start_time | Actual Start Time | Datetime | 0 | 1 | 0 |  |  |
| actual_end_time | Actual End Time | Datetime | 0 | 1 | 0 |  |  |
| column_break_11 |  | Column Break | 0 | 0 | 0 |  |  |
| actual_operation_time | Actual Operation Time | Float | 0 | 1 | 0 |  |  |
| actual_operating_cost | Actual Operating Cost | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| batch_size | Batch Size | Float | 0 | 1 | 0 |  |  |
| sequence_id | Sequence ID | Int | 0 | 0 | 0 |  |  |
| column_break_4 |  | Column Break | 0 | 0 | 0 |  |  |
| section_break_10 |  | Section Break | 0 | 0 | 0 |  |  |
| workstation_type | Workstation Type | Link / Workstation Type | 0 | 0 | 0 |  |  |
| process_loss_qty | Process Loss Qty | Float | 0 | 1 | 0 |  |  |

Permissions [].

- `apps/erpnext/erpnext/manufacturing/doctype/work_order_operation/work_order_operation.py`
  - Class `WorkOrderOperation` (L8), bases `Document`.
- No adjacent .js file.

## Job Card

JSON `apps/erpnext/erpnext/manufacturing/doctype/job_card/job_card.json`

DocType settings `is_submittable=1`, `autoname=naming_series:`, `title_field=operation`, `naming_rule=By "Naming Series" field`, `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| work_order | Work Order | Link / Work Order | 1 | 0 | 0 |  |  |
| bom_no | BOM No | Link / BOM | 0 | 1 | 0 |  |  |
| workstation | Workstation | Link / Workstation | 1 | 0 | 0 |  |  |
| operation | Operation | Link / Operation | 1 | 0 | 0 |  |  |
| column_break_4 |  | Column Break | 0 | 0 | 0 |  |  |
| posting_date | Posting Date | Date | 0 | 0 | 0 | Today |  |
| company | Company | Link / Company | 1 | 0 | 0 |  |  |
| for_quantity | Qty To Manufacture | Float | 0 | 0 | 0 |  |  |
| wip_warehouse | WIP Warehouse | Link / Warehouse | 1 | 0 | 0 |  |  |
| timing_detail | Actual Time | Section Break | 0 | 0 | 0 |  |  |
| time_logs | Time Logs | Table / Job Card Time Log | 0 | 0 | 0 |  |  |
| section_break_13 |  | Section Break | 0 | 0 | 0 |  |  |
| total_completed_qty | Total Completed Qty | Float | 0 | 1 | 0 | 0 |  |
| column_break_15 |  | Column Break | 0 | 0 | 0 |  |  |
| total_time_in_mins | Total Time in Mins | Float | 0 | 1 | 0 |  |  |
| section_break_8 | Raw Materials | Tab Break | 0 | 0 | 0 |  |  |
| items | Items | Table / Job Card Item | 0 | 0 | 0 |  |  |
| more_information | More Information | Tab Break | 0 | 0 | 0 |  |  |
| operation_id | Operation ID | Data | 0 | 1 | 1 |  |  |
| transferred_qty | FG Qty from Transferred Raw Materials | Float | 0 | 1 | 0 | 0 |  |
| requested_qty | Requested Qty | Float | 0 | 1 | 0 | 0 |  |
| project | Project | Link / Project | 0 | 0 | 0 |  |  |
| remarks | Remarks | Small Text | 0 | 0 | 0 |  |  |
| column_break_20 |  | Column Break | 0 | 0 | 0 |  |  |
| status | Status | Select / Open / Work In Progress / Material Transferred / On Hold / Submitted / Cancelled / Completed | 0 | 1 | 0 | Open |  |
| job_started | Job Started | Check | 0 | 1 | 1 | 0 |  |
| started_time | Started Time | Datetime | 0 | 1 | 1 |  |  |
| amended_from | Amended From | Link / Job Card | 0 | 1 | 0 |  |  |
| naming_series | Naming Series | Select / PO-JOB.##### | 1 | 0 | 0 | PO-JOB.##### |  |
| production_section | Operation & Workstation | Tab Break | 0 | 0 | 0 |  |  |
| column_break_12 |  | Column Break | 0 | 0 | 0 |  |  |
| production_item | Production Item | Link / Item | 0 | 1 | 0 |  | fetch_from=bom_no.item |
| barcode | Barcode | Barcode | 0 | 1 | 0 |  |  |
| item_name | Item Name | Read Only | 0 | 0 | 0 |  | fetch_from=production_item.item_name; fetch_if_empty=1 |
| current_time | Current Time | Int | 0 | 1 | 1 |  |  |
| operation_row_number | Operation Row Number | Select | 0 | 0 | 0 |  |  |
| sequence_id | Sequence Id | Int | 0 | 1 | 0 |  |  |
| quality_inspection | Quality Inspection | Link / Quality Inspection | 0 | 0 | 0 |  | depends_on=eval:!doc.__islocal; |
| sub_operations | Sub Operations | Table / Job Card Operation | 0 | 1 | 0 |  |  |
| section_break_21 | Sub Operations | Tab Break | 0 | 0 | 0 |  |  |
| hour_rate | Hour Rate | Currency | 0 | 0 | 0 |  | depends_on=is_corrective_job_card |
| corrective_operation_section | Corrective Operation | Tab Break | 0 | 0 | 0 |  | depends_on=is_corrective_job_card |
| is_corrective_job_card | Is Corrective Job Card | Check | 0 | 1 | 0 | 0 |  |
| column_break_33 |  | Column Break | 0 | 0 | 0 |  |  |
| for_job_card | For Job Card | Link / Job Card | 0 | 1 | 0 |  |  |
| for_operation | For Operation | Link / Operation | 0 | 0 | 0 |  | fetch_from=for_job_card.operation; fetch_if_empty=1 |
| employee | Employee | Table MultiSelect / Job Card Time Log | 0 | 0 | 0 |  |  |
| serial_no | Serial No | Small Text | 0 | 1 | 1 |  |  |
| batch_no | Batch No | Link / Batch | 0 | 1 | 1 |  |  |
| scrap_items_section | Scrap Items | Tab Break | 0 | 0 | 0 |  |  |
| scrap_items | Scrap Items | Table / Job Card Scrap Item | 0 | 0 | 0 |  |  |
| quality_inspection_template | Quality Inspection Template | Link / Quality Inspection Template | 0 | 0 | 0 |  | fetch_from=operation.quality_inspection_template |
| workstation_type | Workstation Type | Link / Workstation Type | 0 | 0 | 0 |  |  |
| expected_start_date | Expected Start Date | Datetime | 0 | 0 | 0 |  |  |
| expected_end_date | Expected End Date | Datetime | 0 | 0 | 0 |  |  |
| serial_and_batch_bundle | Serial and Batch Bundle | Link / Serial and Batch Bundle | 0 | 0 | 0 |  |  |
| process_loss_qty | Process Loss Qty | Float | 0 | 1 | 0 |  | depends_on=process_loss_qty |
| connections_tab | Connections | Tab Break | 0 | 0 | 0 |  |  |
| scheduled_time_section | Scheduled Time | Section Break | 0 | 0 | 0 |  |  |
| column_break_jkir |  | Column Break | 0 | 0 | 0 |  |  |
| time_required | Expected Time Required (In Mins) | Float | 0 | 0 | 0 |  |  |
| section_break_05am |  | Section Break | 0 | 0 | 0 |  |  |
| scheduled_time_logs | Scheduled Time Logs | Table / Job Card Scheduled Time | 0 | 1 | 0 |  |  |
| actual_start_date | Actual Start Date | Datetime | 0 | 1 | 0 |  |  |
| actual_end_date | Actual End Date | Datetime | 0 | 1 | 0 |  |  |
| quality_inspection_section | Quality Inspection | Section Break | 0 | 0 | 0 |  |  |
| column_break_fcmp |  | Column Break | 0 | 0 | 0 |  |  |

Permissions [{"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "export": 1, "print": 1, "read": 1, "report": 1, "role": "System Manager", "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "export": 1, "print": 1, "read": 1, "report": 1, "role": "Manufacturing User", "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "export": 1, "print": 1, "read": 1, "report": 1, "role": "Manufacturing Manager", "share": 1, "submit": 1, "write": 1}].

- `apps/erpnext/erpnext/manufacturing/doctype/job_card/job_card.py`
  - Class `OverlapError` (L33), bases `frappe.ValidationError`.
  - Class `OperationMismatchError` (L37), bases `frappe.ValidationError`.
  - Class `OperationSequenceError` (L41), bases `frappe.ValidationError`.
  - Class `JobCardCancelError` (L45), bases `frappe.ValidationError`.
  - Class `JobCardOverTransferError` (L49), bases `frappe.ValidationError`.
  - Class `JobCard` (L53), bases `Document`.
    - `onload` L128
    - `has_stock_entry` L134
    - `before_validate` L137
    - `validate` L140
    - `on_update` L149
    - `validate_job_card_qty` L152
    - `set_sub_operations` L193
    - `validate_time_logs` L206
    - `get_overlap_for` L240
    - `has_overlap` L276
    - `get_time_logs` L313
    - `get_open_job_cards` L371
    - `get_workstation_based_on_available_slot` L394
    - `time_slot_wise_busy_workstations` L412
    - `schedule_time_logs` L421
    - `validate_overlap_for_workstation` L435
    - `check_workstation_time` L460
    - `add_time_log` L520
    - `add_start_time_log` L564
    - `set_employees` L567
    - `reset_timer_value` L571
    - `update_sub_operation_status` L586
    - `update_time_logs` L629
    - `get_required_items` L641
    - `before_save` L672
    - `on_submit` L676
    - `on_cancel` L682
    - `validate_transfer_qty` L686
    - `validate_job_card` L694
    - `set_expected_and_actual_time` L733
    - `set_process_loss` L759
    - `update_work_order` L768
    - `update_corrective_in_work_order` L797
    - `validate_produced_quantity` L810
    - `update_work_order_data` L827
    - `get_current_operation_data` L863
    - `set_transferred_qty_in_job_card_item` L879
    - `set_transferred_qty` L936
    - `set_status` L982
    - `set_wip_warehouse` L1011
    - `validate_operation_id` L1015
    - `validate_sequence_id` L1032
    - `validate_work_order` L1076
    - `is_work_order_closed` L1080
    - `update_status_in_workstation` L1089
  - Function `make_time_log` L1097
  - Function `get_operation_details` L1108
  - Function `get_operations` L1118
  - Function `make_material_request` L1138
  - Function `make_stock_entry` L1169
  - Function `time_diff_in_minutes` L1226
  - Function `get_job_details` L1231
  - Function `make_corrective_job_card` L1279
- `apps/erpnext/erpnext/manufacturing/doctype/job_card/job_card.js`
  - L4 `frappe.ui.form.on("Job Card", {`
  - L6 `frm.set_query("operation", function () {`
  - L15 `frm.set_query("serial_and_batch_bundle", () => {`
  - L26 `frm.set_query("item_code", "scrap_items", () => {`
  - L62 `frm.add_custom_button(`
  - L76 `frm.add_custom_button(`
  - L90 `frm.set_query("quality_inspection", function () {`
  - L136 `frm.set_df_property("items", "hidden", 1);`
  - L170 `frm.add_custom_button(`
  - L246 `frm.set_value("operation_id", r.message[0].name);`
  - L259 `frm.set_df_property("operation_row_number", "options", args);`
  - L260 `frm.set_df_property("operation_row_number", "description", description);`
  - L272 `frm.set_value("operation_id", frm.doc.operation_row_number);`
  - L285 `frm.add_custom_button(__("Start Job"), () => {`
  - L304 `frm.add_custom_button(__("Resume Job"), () => {`
  - L308 `frm.add_custom_button(__("Pause Job"), () => {`
  - L312 `frm.add_custom_button(__("Complete Job"), () => {`
  - L397 `frm.set_value("started_time", "");`
  - L464 `frm.call({`
  - L506 `frm.set_value("process_loss_qty", process_loss_qty);`
  - L513 `frappe.ui.form.on("Job Card Time Log", {`
  - L519 `frm.set_value("started_time", "");`

## Job Card Time Log

JSON `apps/erpnext/erpnext/manufacturing/doctype/job_card_time_log/job_card_time_log.json`

DocType settings `istable=1`, `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| from_time | From Time | Datetime | 0 | 0 | 0 |  |  |
| to_time | To Time | Datetime | 0 | 0 | 0 |  |  |
| column_break_2 |  | Column Break | 0 | 0 | 0 |  |  |
| time_in_mins | Time In Mins | Float | 0 | 1 | 0 |  |  |
| completed_qty | Completed Qty | Float | 0 | 0 | 0 | 0 |  |
| employee | Employee | Link / Employee | 0 | 0 | 0 |  |  |
| operation | Operation | Link / Operation | 0 | 1 | 0 |  |  |

Permissions [].

- `apps/erpnext/erpnext/manufacturing/doctype/job_card_time_log/job_card_time_log.py`
  - Class `JobCardTimeLog` (L8), bases `Document`.
- No adjacent .js file.

## Stock Entry

JSON `apps/erpnext/erpnext/stock/doctype/stock_entry/stock_entry.json`

DocType settings `is_submittable=1`, `autoname=naming_series:`, `title_field=stock_entry_type`, `naming_rule=By "Naming Series" field`, `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| naming_series | Series | Select / MAT-STE-.YYYY.- | 1 | 0 | 0 |  |  |
| stock_entry_type | Stock Entry Type | Link / Stock Entry Type | 1 | 0 | 0 |  |  |
| outgoing_stock_entry | Stock Entry (Outward GIT) | Link / Stock Entry | 0 | 1 | 0 |  | depends_on=eval:doc.purpose == 'Material Transfer' |
| purpose | Purpose | Select / Material Issue / Material Receipt / Material Transfer / Material Transfer for Manufacture / Material Consumption for Manufacture / Manufacture / Repack / Send to Subcontractor / Disassemble | 0 | 1 | 1 |  | fetch_from=stock_entry_type.purpose |
| company | Company | Link / Company | 1 | 0 | 0 |  |  |
| work_order | Work Order | Link / Work Order | 0 | 0 | 0 |  | depends_on=eval:in_list(["Material Transfer for Manufacture", "Manufacture", "Material Consumption for Manufacture", "Disassemble"], doc.purpose) |
| purchase_order | Purchase Order | Link / Purchase Order | 0 | 0 | 0 |  | depends_on=eval: erpnext.stock.is_subcontracting_or_return_transfer(doc) |
| subcontracting_order | Subcontracting Order | Link / Subcontracting Order | 0 | 0 | 0 |  | depends_on=eval: erpnext.stock.is_subcontracting_or_return_transfer(doc) |
| delivery_note_no | Delivery Note No | Link / Delivery Note | 0 | 0 | 0 |  | depends_on=eval:doc.purpose=="Sales Return" |
| sales_invoice_no | Sales Invoice No | Link / Sales Invoice | 0 | 0 | 0 |  | depends_on=eval:doc.purpose=="Sales Return" |
| purchase_receipt_no | Purchase Receipt No | Link / Purchase Receipt | 0 | 0 | 0 |  | depends_on=eval:doc.purpose=="Purchase Return" |
| col2 |  | Column Break | 0 | 0 | 0 |  |  |
| posting_date | Posting Date | Date | 0 | 0 | 0 | Today |  |
| posting_time | Posting Time | Time | 0 | 0 | 0 | Now |  |
| set_posting_time | Edit Posting Date and Time | Check | 0 | 0 | 0 | 0 | depends_on=eval:doc.docstatus==0 |
| inspection_required | Inspection Required | Check | 0 | 0 | 0 | 0 |  |
| from_bom | From BOM | Check | 0 | 0 | 0 | 0 | depends_on=eval:in_list(["Material Issue", "Material Transfer", "Manufacture", "Repack", "Send to Subcontractor", "Material Transfer for Manufacture", "Material Consumption for Manufacture", "Disassemble"], doc.purpose) |
| bom_no | BOM No | Link / BOM | 0 | 0 | 0 |  | depends_on=from_bom |
| fg_completed_qty | Finished Good Quantity  | Float | 0 | 0 | 0 |  | depends_on=from_bom |
| cb1 |  | Column Break | 0 | 0 | 0 |  |  |
| use_multi_level_bom | Use Multi-Level BOM | Check | 0 | 0 | 0 | 1 | depends_on=from_bom |
| get_items | Get Items | Button | 0 | 0 | 0 |  | depends_on=from_bom |
| from_warehouse | Default Source Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| source_warehouse_address | Source Warehouse Address Link | Link / Address | 0 | 0 | 0 |  | depends_on=from_warehouse |
| source_address_display | Source Warehouse Address | Small Text | 0 | 1 | 0 |  |  |
| cb0 |  | Column Break | 0 | 0 | 0 |  |  |
| to_warehouse | Default Target Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| target_warehouse_address | Target Warehouse Address Link | Link / Address | 0 | 0 | 0 |  | depends_on=to_warehouse |
| target_address_display | Target Warehouse Address | Small Text | 0 | 1 | 0 |  |  |
| sb0 |  | Section Break / Simple | 0 | 0 | 0 |  |  |
| scan_barcode | Scan Barcode | Data / Barcode | 0 | 0 | 0 |  |  |
| items | Items | Table / Stock Entry Detail | 1 | 0 | 0 |  |  |
| get_stock_and_rate | Update Rate and Availability | Button / get_stock_and_rate | 0 | 0 | 0 |  |  |
| section_break_19 |  | Section Break | 0 | 0 | 0 |  |  |
| total_incoming_value | Total Incoming Value (Receipt) | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| column_break_22 |  | Column Break | 0 | 0 | 0 |  |  |
| total_outgoing_value | Total Outgoing Value (Consumption) | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| value_difference | Total Value Difference (Incoming - Outgoing) | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| additional_costs_section | Additional Costs | Tab Break | 0 | 0 | 0 |  |  |
| additional_costs | Additional Costs | Table / Landed Cost Taxes and Charges | 0 | 0 | 0 |  |  |
| total_additional_costs | Total Additional Costs | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| contact_section | Supplier Details | Section Break | 0 | 0 | 0 |  | depends_on=eval: erpnext.stock.is_subcontracting_or_return_transfer(doc) |
| supplier | Supplier | Link / Supplier | 0 | 0 | 0 |  | depends_on=eval: erpnext.stock.is_subcontracting_or_return_transfer(doc) |
| supplier_name | Supplier Name | Data | 0 | 1 | 0 |  | depends_on=eval: erpnext.stock.is_subcontracting_or_return_transfer(doc) |
| supplier_address | Supplier Address | Link / Address | 0 | 0 | 0 |  | depends_on=eval: erpnext.stock.is_subcontracting_or_return_transfer(doc) |
| address_display | Address | Small Text | 0 | 0 | 0 |  |  |
| printing_settings | Printing Settings | Section Break | 0 | 0 | 0 |  |  |
| select_print_heading | Print Heading | Link / Print Heading | 0 | 0 | 0 |  |  |
| letter_head | Letter Head | Link / Letter Head | 0 | 0 | 0 |  |  |
| more_info | More Information | Section Break | 0 | 0 | 0 |  |  |
| is_opening | Is Opening | Select / No / Yes | 0 | 0 | 0 |  |  |
| project | Project | Link / Project | 0 | 0 | 0 |  |  |
| remarks | Remarks | Text | 0 | 0 | 0 |  |  |
| col5 |  | Column Break | 0 | 0 | 0 |  |  |
| per_transferred | Per Transferred | Percent | 0 | 1 | 0 |  |  |
| total_amount | Total Amount | Currency / Company:company:default_currency | 0 | 1 | 0 |  | depends_on=total_amount |
| job_card | Job Card | Link / Job Card | 0 | 1 | 0 |  |  |
| amended_from | Amended From | Link / Stock Entry | 0 | 1 | 0 |  |  |
| credit_note | Credit Note | Link / Journal Entry | 0 | 0 | 1 |  |  |
| accounting_dimensions_section | Accounting Dimensions | Tab Break | 0 | 0 | 0 |  |  |
| pick_list | Pick List | Link / Pick List | 0 | 1 | 0 |  |  |
| print_settings_col_break |  | Column Break | 0 | 0 | 0 |  |  |
| add_to_transit | Add to Transit | Check | 0 | 0 | 0 | 0 | depends_on=eval: doc.purpose=='Material Transfer' && !doc.outgoing_stock_entry; fetch_from=stock_entry_type.add_to_transit; fetch_if_empty=1 |
| apply_putaway_rule | Apply Putaway Rule | Check | 0 | 0 | 0 | 0 | depends_on=eval:in_list(["Material Transfer", "Material Receipt"], doc.purpose) |
| is_return | Is Return | Check | 0 | 1 | 1 | 0 |  |
| bom_info_section | BOM Info | Section Break | 0 | 0 | 0 |  |  |
| section_break_jwgn | Default Warehouse | Section Break | 0 | 0 | 0 |  |  |
| other_info_tab | Other Info | Tab Break | 0 | 0 | 0 |  |  |
| supplier_info_tab | Supplier Info | Tab Break | 0 | 0 | 0 |  |  |
| stock_entry_details_tab | Details | Tab Break | 0 | 0 | 0 |  |  |
| section_break_7qsm | Process Loss | Section Break | 0 | 0 | 0 |  | depends_on=eval: doc.fg_completed_qty > 0 && in_list(["Manufacture", "Repack"], doc.purpose) |
| process_loss_qty | Process Loss Qty | Float | 0 | 0 | 0 |  | depends_on=eval: doc.fg_completed_qty > 0 && in_list(["Manufacture", "Repack"], doc.purpose) |
| column_break_e92r |  | Column Break | 0 | 0 | 0 |  |  |
| process_loss_percentage | % Process Loss | Percent | 0 | 0 | 0 |  | depends_on=eval:doc.from_bom && doc.fg_completed_qty |
| items_section | Items | Section Break | 0 | 0 | 0 |  |  |
| column_break_eaoa |  | Column Break | 0 | 0 | 0 |  |  |
| asset_repair | Asset Repair | Link / Asset Repair | 0 | 1 | 0 |  | depends_on=eval:doc.asset_repair |
| tab_connections | Connections | Tab Break | 0 | 0 | 0 |  |  |
| last_scanned_warehouse | Last Scanned Warehouse | Data | 0 | 0 | 0 |  | depends_on=eval: doc.last_scanned_warehouse; is_virtual=1 |

Permissions [{"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Stock User", "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Manufacturing User", "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Manufacturing Manager", "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "export": 1, "import": 1, "print": 1, "read": 1, "report": 1, "role": "Stock Manager", "share": 1, "submit": 1, "write": 1}].

- `apps/erpnext/erpnext/stock/doctype/stock_entry/stock_entry.py`
  - Class `FinishedGoodError` (L58), bases `frappe.ValidationError`.
  - Class `IncorrectValuationRateError` (L62), bases `frappe.ValidationError`.
  - Class `DuplicateEntryForWorkOrderError` (L66), bases `frappe.ValidationError`.
  - Class `OperationsNotCompleteError` (L70), bases `frappe.ValidationError`.
  - Class `MaxSampleAlreadyRetainedError` (L74), bases `frappe.ValidationError`.
  - Class `StockEntry` (L83), bases `StockController`.
    - `__init__` L162
    - `onload` L183
    - `before_validate` L187
    - `validate` L195
    - `on_submit` L244
    - `on_cancel` L267
    - `on_update` L300
    - `set_job_card_data` L303
    - `validate_job_card_item` L313
    - `validate_work_order_status` L331
    - `validate_purpose` L336
    - `delete_linked_stock_entry` L359
    - `delink_asset_repair_sabb` L371
    - `set_transfer_qty` L392
    - `update_cost_in_project` L405
    - `validate_item` L442
    - `validate_fg_completed_qty` L492
    - `validate_difference_account` L520
    - `validate_warehouse` L565
    - `validate_work_order` L631
    - `check_if_operations_completed` L650
    - `check_duplicate_entry_for_work_order` L688
    - `set_actual_qty` L724
    - `validate_component_and_quantities` L767
    - `get_matched_items` L799
    - `get_stock_and_rate` L807
    - `calculate_rate_and_amount` L817
    - `set_basic_rate` L825
    - `set_rate_for_outgoing_items` L886
    - `get_args_for_incoming_rate` L902
    - `get_basic_rate_for_repacked_items` L921
    - `get_basic_rate_for_manufactured_item` L931
    - `distribute_additional_costs` L998
    - `update_valuation_rate` L1022
    - `set_total_incoming_outgoing_value` L1029
    - `set_total_amount` L1039
    - `set_stock_entry_type` L1044
    - `set_purpose_for_stock_entry` L1050
    - `make_serial_and_batch_bundle_for_outward` L1054
    - `validate_subcontract_order` L1116
    - `validate_bom` L1279
    - `validate_purchase_order` L1285
    - `validate_closed_subcontracting_order` L1298
    - `mark_finished_and_scrap_items` L1302
    - `get_finished_item` L1325
    - `validate_finished_goods` L1334
    - `update_stock_ledger` L1398
    - `get_finished_item_row` L1414
    - `validate_serial_batch_bundle_type` L1423
    - `get_sle_for_source_warehouse` L1435
    - `make_serial_and_batch_bundle_for_transfer` L1474
    - `get_sle_for_target_warehouse` L1496
    - `get_gl_entries` L1539
    - `update_work_order` L1617
    - `update_disassembled_order` L1647
    - `get_item_details` L1655
    - `set_items_for_stock_in` L1772
    - `get_items_for_disassembly` L1796
    - `get_items_from_manufacture_entry` L1827
    - `get_items` L1855
    - `set_scrap_items` L1971
    - `set_process_loss_qty` L1980
    - `set_work_order_details` L2015
    - `load_items_from_bom` L2030
    - `set_batchwise_finished_goods` L2070
    - `add_batchwise_finished_good` L2078
    - `add_finished_goods` L2101
    - `get_bom_raw_materials` L2104
    - `get_bom_scrap_material` L2147
    - `get_scrap_items_from_job_card` L2194
    - `get_completed_job_card_qty` L2238
    - `get_used_scrap_items` L2241
    - `get_unconsumed_raw_materials` L2259
    - `add_transfered_raw_materials_in_items` L2297
    - `update_batches_to_be_consume` L2333
    - `update_item_in_stock_entry_detail` L2359
    - `get_serial_nos_based_on_transferred_batch` L2401
    - `get_pending_raw_materials` L2410
    - `get_pro_order_required_items` L2461
    - `get_job_card_item_codes` L2510
    - `add_to_stock_entry_detail` L2519
    - `validate_with_material_request` L2575
    - `validate_batch` L2605
    - `update_subcontract_order_supplied_items` L2629
    - `update_transferred_qty` L2669
    - `update_quality_inspection` L2730
    - `set_material_request_transfer_status` L2745
    - `set_serial_no_batch_for_finished_good` L2762
    - `get_available_serial_nos` L2793
    - `update_subcontracting_order_status` L2812
    - `update_pick_list_status` L2820
    - `set_missing_values` L2825
  - Function `move_sample_to_retention_warehouse` L2833
  - Function `make_stock_in_entry` L2887
  - Function `get_work_order_details` L2938
  - Function `get_operating_cost_per_unit` L2952
  - Function `get_used_alternative_items` L2982
  - Function `get_valuation_rate_for_finished_good_entry` L3013
  - Function `get_uom_details` L3035
  - Function `get_expired_batch_items` L3052
  - Function `get_expired_batches` L3074
  - Function `get_warehouse_details` L3094
  - Function `validate_sample_quantity` L3116
  - Function `get_supplied_items` L3146
  - Function `get_items_from_subcontract_order` L3185
  - Function `get_available_materials` L3199
  - Function `get_stock_entry_data` L3258
  - Function `create_serial_and_batch_bundle` L3321
  - Function `get_batchwise_serial_nos` L3381
- `apps/erpnext/erpnext/stock/doctype/stock_entry/stock_entry.js`
  - L8 `frappe.ui.form.on("Stock Entry", {`
  - L20 `frm.set_query("work_order", function () {`
  - L30 `frm.set_query("outgoing_stock_entry", function () {`
  - L39 `frm.set_query("source_warehouse_address", function () {`
  - L48 `frm.set_query("target_warehouse_address", function () {`
  - L68 `frm.set_query("from_warehouse", function () {`
  - L73 `frm.set_query("s_warehouse", "items", function () {`
  - L82 `frm.set_query("batch_no", "items", function (doc, cdt, cdn) {`
  - L131 `frm.set_query("serial_and_batch_bundle", "items", (doc, cdt, cdn) => {`
  - L164 `frm.add_custom_button(`
  - L190 `frm.set_query("quality_inspection", "items", function (doc, cdt, cdn) {`
  - L219 `frm.add_custom_button(`
  - L255 `frm.add_custom_button(__("Alternate Item"), () => {`
  - L278 `frm.add_custom_button(__("End Transit"), function () {`
  - L287 `frm.add_custom_button(`
  - L303 `frm.add_custom_button(`
  - L322 `frm.add_custom_button(`
  - L371 `frm.add_custom_button(`
  - L379 `frm.set_value("items", []);`
  - L410 `frm.add_custom_button(__("Create Sample Retention Stock Entry"), function () {`
  - L449 `frm.add_custom_button(`
  - L507 `frm.set_value("purpose", "Manufacture");`
  - L563 `frappe.model.set_value(cdt, cdn, "basic_rate", r.message \|\| 0.0);`
  - L598 `frappe.model.set_value(cdt, cdn, field, r.message[field] \|\| 0.0);`
  - L614 `frm.add_custom_button(`
  - L727 `frm.set_value(`
  - L750 `frm.set_value("to_warehouse", "");`
  - L773 `frm.set_value("to_warehouse", r.default_in_transit_warehouse);`
  - L785 `frm.set_value("subcontracting_order", "");`
  - L797 `frm.set_value("purchase_order", "");`
  - L828 `frappe.ui.form.on("Stock Entry Detail", {`
  - L852 `frappe.model.set_value(cdt, cdn, "allow_zero_valuation_rate", 0);`
  - L877 `frappe.model.set_value(cdt, cdn, r.message);`
  - L912 `// set_value trigger barcode function and barcode set qty to 1 in stock_controller.js, to avoid this set value manually instead of set value.`
  - L914 `frappe.model.set_value(cdt, cdn, k, v); // qty and it's subsequent fields weren't triggered`
  - L959 `frappe.model.set_value(cdt, cdn, {`
  - L986 `frappe.model.set_value(cdt, cdn, "sample_quantity", r.message);`
  - L992 `frappe.ui.form.on("Landed Cost Taxes and Charges", {`
  - L1028 `this.frm.set_query("purchase_order", function () {`
  - L1038 `this.frm.set_query("subcontracting_order", function () {`
  - L1066 `this.frm.set_query("supplier_address", erpnext.queries.address_query);`
  - L1097 `frappe.model.set_value(cdt, cdn, {`
  - L1115 `frappe.model.set_value(`
  - L1132 `frappe.model.set_value(item.doctype, item.name, "use_serial_batch_fields", 1);`
  - L1162 `this.frm.set_value("letter_head", company_doc.default_letter_head);`
  - L1176 `return this.frm.call({`
  - L1216 `return this.frm.call({`
  - L1249 `me.frm.set_value(field, r.message[field]);`
  - L1254 `me.frm.set_value("to_warehouse", r.message["wip_warehouse"]);`
  - L1262 `me.frm.set_value("to_warehouse", r.message["fg_warehouse"]);`
  - L1265 `me.frm.set_value("from_warehouse", r.message["wip_warehouse"]);`
  - L1279 `this.frm.add_custom_button(`
  - L1302 `frappe.model.set_value(row.doctype, row.name, "use_serial_batch_fields", 1);`
  - L1360 `this.frm.set_value("from_bom", 0);`
  - L1391 `frappe.model.set_value(item.doctype, item.name, {`

## Stock Entry Detail

JSON `apps/erpnext/erpnext/stock/doctype/stock_entry_detail/stock_entry_detail.json`

DocType settings `istable=1`, `autoname=hash`, `naming_rule=Random`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| barcode | Barcode | Data | 0 | 0 | 0 |  |  |
| section_break_2 |  | Section Break | 0 | 0 | 0 |  |  |
| s_warehouse | Source Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| col_break1 |  | Column Break | 0 | 0 | 0 |  |  |
| t_warehouse | Target Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| sec_break1 |  | Section Break | 0 | 0 | 0 |  |  |
| item_code | Item Code | Link / Item | 1 | 0 | 0 |  |  |
| col_break2 |  | Column Break | 0 | 0 | 0 |  |  |
| item_name | Item Name | Data | 0 | 1 | 0 |  |  |
| section_break_8 | Description | Section Break | 0 | 0 | 0 |  |  |
| description | Description | Text Editor | 0 | 0 | 0 |  |  |
| column_break_10 |  | Column Break | 0 | 0 | 0 |  |  |
| image | Image | Attach | 0 | 0 | 1 |  |  |
| image_view | Image View | Image / image | 0 | 0 | 0 |  |  |
| qty | Qty | Float | 1 | 0 | 0 |  |  |
| basic_rate | Basic Rate (as per Stock UOM) | Currency / Company:company:default_currency | 0 | 0 | 0 |  |  |
| basic_amount | Basic Amount | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| additional_cost | Additional Cost | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| amount | Amount | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| valuation_rate | Valuation Rate | Currency / Company:company:default_currency | 0 | 1 | 0 |  |  |
| col_break3 |  | Column Break | 0 | 0 | 0 |  |  |
| uom | UOM | Link / UOM | 1 | 0 | 0 |  |  |
| conversion_factor | Conversion Factor | Float | 1 | 0 | 0 |  | depends_on=eval:doc.uom != doc.stock_uom |
| stock_uom | Stock UOM | Link / UOM | 1 | 1 | 0 |  | depends_on=eval:doc.uom != doc.stock_uom; fetch_from=item_code.stock_uom |
| transfer_qty | Qty as per Stock UOM | Float | 1 | 1 | 0 |  | depends_on=eval:doc.uom != doc.stock_uom |
| retain_sample | Retain Sample | Check | 0 | 1 | 0 | 0 | fetch_from=item_code.retain_sample |
| sample_quantity | Sample Quantity | Int | 0 | 0 | 0 |  | depends_on=retain_sample |
| serial_no_batch | Serial No / Batch | Section Break | 0 | 0 | 0 |  |  |
| serial_no | Serial No | Text | 0 | 0 | 0 |  | depends_on=eval:doc.use_serial_batch_fields === 1 |
| col_break4 |  | Column Break | 0 | 0 | 0 |  |  |
| batch_no | Batch No | Link / Batch | 0 | 0 | 0 |  | depends_on=eval:doc.use_serial_batch_fields === 1 |
| quality_inspection | Quality Inspection | Link / Quality Inspection | 0 | 0 | 0 |  | depends_on=eval:parent.inspection_required && doc.t_warehouse |
| accounting | Accounting | Section Break | 0 | 0 | 0 |  |  |
| expense_account | Difference Account | Link / Account | 0 | 0 | 0 |  | depends_on=eval:cint(erpnext.is_perpetual_inventory_enabled(parent.company)) |
| cost_center | Cost Center | Link / Cost Center | 0 | 0 | 0 | :Company | depends_on=eval:cint(erpnext.is_perpetual_inventory_enabled(parent.company)) |
| more_info | More Information | Section Break | 0 | 0 | 0 |  |  |
| allow_zero_valuation_rate | Allow Zero Valuation Rate | Check | 0 | 0 | 0 | 0 | read_only_depends_on=eval:doc.s_warehouse |
| actual_qty | Actual Qty (at source/target) | Float | 0 | 1 | 0 |  |  |
| bom_no | BOM No | Link / BOM | 0 | 0 | 1 |  |  |
| allow_alternative_item | Allow Alternative Item | Check | 0 | 1 | 0 | 0 | depends_on=s_warehouse |
| col_break6 |  | Column Break | 0 | 0 | 0 |  |  |
| material_request | Material Request | Link / Material Request | 0 | 1 | 1 |  |  |
| material_request_item | Material Request Item | Link / Material Request Item | 0 | 1 | 1 |  |  |
| original_item | Original Item | Link / Item | 0 | 1 | 1 |  |  |
| subcontracted_item | Subcontracted Item | Link / Item | 0 | 0 | 0 |  | depends_on=eval:parent.purpose == 'Send to Subcontractor' |
| reference_section | Reference | Section Break | 0 | 0 | 0 |  |  |
| against_stock_entry | Against Stock Entry | Link / Stock Entry | 0 | 1 | 0 |  |  |
| ste_detail | Stock Entry Child | Data | 0 | 1 | 0 |  |  |
| column_break_51 |  | Column Break | 0 | 0 | 0 |  |  |
| transferred_qty | Transferred Qty | Float | 0 | 1 | 0 |  |  |
| accounting_dimensions_section | Accounting Dimensions | Section Break | 0 | 0 | 0 |  |  |
| dimension_col_break |  | Column Break | 0 | 0 | 0 |  |  |
| item_group | Item Group | Data | 0 | 0 | 0 |  | fetch_from=item_code.item_group |
| reference_purchase_receipt | Reference Purchase Receipt | Link / Purchase Receipt | 0 | 1 | 0 |  |  |
| project | Project | Link / Project | 0 | 0 | 0 |  |  |
| po_detail | PO Supplied Item | Data | 0 | 1 | 1 |  |  |
| sco_rm_detail | SCO Supplied Item | Data | 0 | 1 | 1 |  |  |
| set_basic_rate_manually | Set Basic Rate Manually | Check | 0 | 0 | 0 | 0 | depends_on=eval:parent.purpose==="Repack" && doc.t_warehouse |
| putaway_rule | Putaway Rule | Link / Putaway Rule | 0 | 1 | 0 |  | depends_on=eval:in_list(["Material Transfer", "Material Receipt"], parent.purpose) |
| quantity_section | Quantity | Section Break | 0 | 0 | 0 |  |  |
| column_break_20 |  | Column Break | 0 | 0 | 0 |  |  |
| rates_section | Rates | Section Break | 0 | 0 | 0 |  |  |
| is_scrap_item | Is Scrap Item | Check | 0 | 0 | 0 | 0 |  |
| is_finished_item | Is Finished Item | Check | 0 | 0 | 0 | 0 |  |
| job_card_item | Job Card Item | Data | 0 | 1 | 1 |  |  |
| has_item_scanned | Has Item Scanned | Check | 0 | 1 | 0 | 0 | depends_on=barcode |
| add_serial_batch_bundle | Add Serial / Batch No | Button | 0 | 0 | 0 |  | depends_on=eval:doc.use_serial_batch_fields === 0 |
| serial_and_batch_bundle | Serial and Batch Bundle | Link / Serial and Batch Bundle | 0 | 0 | 0 |  | depends_on=eval:doc.use_serial_batch_fields === 0 \\|\\| doc.docstatus === 1 |
| use_serial_batch_fields | Use Serial No / Batch Fields | Check | 0 | 0 | 0 | 0 |  |
| section_break_rdtg |  | Section Break | 0 | 0 | 0 |  | depends_on=eval:doc.use_serial_batch_fields === 1 |
| column_break_prps |  | Column Break | 0 | 0 | 0 |  |  |

Permissions [].

- `apps/erpnext/erpnext/stock/doctype/stock_entry_detail/stock_entry_detail.py`
  - Class `StockEntryDetail` (L8), bases `Document`.
- No adjacent .js file.

## Material Request

JSON `apps/erpnext/erpnext/stock/doctype/material_request/material_request.json`

DocType settings `is_submittable=1`, `autoname=naming_series:`, `title_field=title`, `naming_rule=By "Naming Series" field`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| type_section |  | Section Break / fa fa-pushpin | 0 | 0 | 0 |  |  |
| naming_series | Series | Select / MAT-MR-.YYYY.- | 1 | 0 | 0 |  |  |
| title | Title | Data | 0 | 0 | 1 | {material_request_type} |  |
| material_request_type | Purpose | Select / Purchase / Material Transfer / Material Issue / Manufacture / Customer Provided | 1 | 0 | 0 |  |  |
| customer | Customer | Link / Customer | 0 | 0 | 0 |  | depends_on=eval:doc.material_request_type=="Customer Provided" |
| column_break_2 |  | Column Break | 0 | 0 | 0 |  |  |
| schedule_date | Required By | Date | 0 | 0 | 0 |  |  |
| company | Company | Link / Company | 1 | 0 | 0 |  |  |
| amended_from | Amended From | Link / Material Request | 0 | 1 | 0 |  |  |
| items_section |  | Section Break / fa fa-shopping-cart | 0 | 0 | 0 |  |  |
| scan_barcode | Scan Barcode | Data / Barcode | 0 | 0 | 0 |  |  |
| items | Items | Table / Material Request Item | 1 | 0 | 0 |  |  |
| transaction_date | Transaction Date | Date | 1 | 0 | 0 | Today |  |
| column_break2 |  | Column Break | 0 | 0 | 0 |  |  |
| status | Status | Select /  / Draft / Submitted / Stopped / Cancelled / Pending / Partially Ordered / Partially Received / Ordered / Issued / Transferred / Received | 0 | 1 | 0 |  |  |
| per_ordered | % Ordered | Percent | 0 | 1 | 0 |  | depends_on=eval:doc.per_ordered > 0 |
| per_received | % Received | Percent | 0 | 1 | 0 |  | depends_on=eval:doc.per_received > 0 |
| printing_details | Printing Details | Section Break | 0 | 0 | 0 |  |  |
| letter_head | Letter Head | Link / Letter Head | 0 | 0 | 0 |  |  |
| select_print_heading | Print Heading | Link / Print Heading | 0 | 0 | 0 |  |  |
| terms_section_break |  | Section Break / fa fa-legal | 0 | 0 | 0 |  |  |
| tc_name | Terms | Link / Terms and Conditions | 0 | 0 | 0 |  |  |
| terms | Terms and Conditions Content | Text Editor | 0 | 0 | 0 |  |  |
| reference | Reference | Section Break | 0 | 0 | 0 |  |  |
| job_card | Job Card | Link / Job Card | 0 | 1 | 0 |  |  |
| warehouse_section | Items | Section Break | 0 | 0 | 0 |  |  |
| set_warehouse | Set Target Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| column_break5 |  | Column Break | 0 | 0 | 0 |  |  |
| set_from_warehouse | Set Source Warehouse | Link / Warehouse | 0 | 0 | 0 |  | depends_on=eval:doc.material_request_type == 'Material Transfer' |
| transfer_status | Transfer Status | Select /  / Not Started / In Transit / Completed | 0 | 1 | 0 |  | depends_on=eval:doc.add_to_transit == 1 |
| work_order | Work Order | Link / Work Order | 0 | 1 | 0 |  |  |
| terms_tab | Terms | Tab Break | 0 | 0 | 0 |  |  |
| more_info_tab | More Info | Tab Break | 0 | 0 | 0 |  |  |
| connections_tab | Connections | Tab Break | 0 | 0 | 0 |  |  |
| status_section | Status | Section Break / fa fa-file-text | 0 | 0 | 0 |  |  |
| column_break_31 |  | Column Break | 0 | 0 | 0 |  |  |
| column_break_35 |  | Column Break | 0 | 0 | 0 |  |  |
| buying_price_list | Price List | Link / Price List | 0 | 0 | 0 |  |  |
| last_scanned_warehouse | Last Scanned Warehouse | Data | 0 | 0 | 0 |  | depends_on=eval: doc.last_scanned_warehouse; is_virtual=1 |

Permissions [{"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "export": 1, "import": 1, "print": 1, "read": 1, "report": 1, "role": "Purchase Manager", "set_user_permissions": 1, "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Stock Manager", "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Stock User", "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Purchase User", "share": 1, "submit": 1, "write": 1}].

- `apps/erpnext/erpnext/stock/doctype/material_request/material_request.py`
  - Class `MaterialRequest` (L27), bases `BuyingController`.
    - `check_if_already_pulled` L78
    - `validate_qty_against_so` L81
    - `validate` L118
    - `before_update_after_submit` L160
    - `validate_material_request_type` L163
    - `set_title` L169
    - `on_submit` L175
    - `before_save` L183
    - `before_submit` L186
    - `before_cancel` L189
    - `check_modified_date` L195
    - `update_status` L202
    - `status_can_change` L208
    - `on_cancel` L233
    - `get_mr_items_ordered_qty` L237
    - `update_completed_qty` L265
    - `update_requested_qty` L317
    - `update_requested_qty_in_production_plan` L338
  - Function `update_completed_and_requested_qty` L356
  - Function `set_missing_values` L378
  - Function `update_item` L385
  - Function `get_list_context` L395
  - Function `update_status` L412
  - Function `make_purchase_order` L419
  - Function `make_request_for_quotation` L477
  - Function `make_purchase_order_based_on_supplier` L502
  - Function `get_items_based_on_default_supplier` L545
  - Function `get_material_requests_based_on_supplier` L558
  - Function `get_default_supplier_query` L602
  - Function `make_supplier_quotation` L632
  - Function `make_stock_entry` L662
  - Function `raise_work_orders` L752
  - Function `create_pick_list` L818
  - Function `make_in_transit_stock_entry` L842
- `apps/erpnext/erpnext/stock/doctype/material_request/material_request.js`
  - L8 `frappe.ui.form.on("Material Request", {`
  - L25 `frm.set_query("item_code", "items", function () {`
  - L31 `frm.set_query("from_warehouse", "items", function (doc) {`
  - L37 `frm.set_query("bom_no", "items", function (doc, cdt, cdn) {`
  - L46 `frm.set_query("buying_price_list", () => {`
  - L63 `frm.set_query("warehouse", "items", function (doc) {`
  - L69 `frm.set_query("set_warehouse", function (doc) {`
  - L75 `frm.set_query("set_from_warehouse", function (doc) {`
  - L102 `frappe.model.set_value(d.doctype, d.name, "from_warehouse", frm.doc.set_from_warehouse);`
  - L109 `frm.add_custom_button(`
  - L120 `frm.add_custom_button(__("Stop"), () => frm.events.update_status(frm, "Stopped"));`
  - L125 `frm.add_custom_button(`
  - L134 `frm.add_custom_button(`
  - L140 `frm.add_custom_button(`
  - L148 `frm.add_custom_button(`
  - L156 `frm.add_custom_button(`
  - L164 `frm.add_custom_button(`
  - L170 `frm.add_custom_button(`
  - L176 `frm.add_custom_button(`
  - L184 `frm.add_custom_button(`
  - L192 `frm.add_custom_button(`
  - L204 `frm.add_custom_button(`
  - L212 `frm.add_custom_button(__("Re-open"), () => frm.events.update_status(frm, "Submitted"));`
  - L304 `frappe.model.set_value(d.doctype, d.name, "rate", d.price_list_rate);`
  - L495 `frm.set_value("set_from_warehouse", "");`
  - L500 `frappe.ui.form.on("Material Request Item", {`
  - L522 `frappe.model.set_value(doctype, name, "amount", item.amount);`
  - L575 `this.frm.set_query("item_code", "items", function (doc, cdt, cdn) {`
  - L617 `frappe.model.set_value(cdt, cdn, "amount", row.amount);`

## Pick List

JSON `apps/erpnext/erpnext/stock/doctype/pick_list/pick_list.json`

DocType settings `is_submittable=1`, `autoname=naming_series:`, `naming_rule=By "Naming Series" field`, `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| company | Company | Link / Company | 1 | 0 | 0 |  |  |
| column_break_4 |  | Column Break | 0 | 0 | 0 |  |  |
| section_break_6 |  | Section Break | 0 | 0 | 0 |  | depends_on=eval:!doc.docstatus |
| parent_warehouse | Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| customer | Customer | Link / Customer | 0 | 0 | 0 |  | depends_on=eval:doc.purpose==='Delivery' |
| work_order | Work Order | Link / Work Order | 0 | 0 | 0 |  | depends_on=eval:doc.purpose==='Material Transfer for Manufacture' |
| locations | Item Locations | Table / Pick List Item | 0 | 0 | 0 |  |  |
| for_qty | Qty of Finished Goods Item | Float | 0 | 1 | 0 |  | depends_on=eval:doc.purpose==='Material Transfer for Manufacture' |
| amended_from | Amended From | Link / Pick List | 0 | 1 | 0 |  |  |
| purpose | Purpose | Select / Material Transfer for Manufacture / Material Transfer / Delivery | 0 | 0 | 0 | Material Transfer for Manufacture |  |
| material_request | Material Request | Link / Material Request | 0 | 0 | 0 |  | depends_on=eval:['Material Transfer', 'Material Issue'].includes(doc.purpose) |
| get_item_locations | Get Item Locations | Button | 0 | 0 | 0 |  | depends_on=eval:doc.docstatus===0 |
| naming_series | Series | Select / STO-PICK-.YYYY.- | 1 | 0 | 0 |  |  |
| print_settings_section | Print Settings | Section Break | 0 | 0 | 0 |  |  |
| group_same_items | Group Same Items | Check | 0 | 0 | 0 | 0 |  |
| section_break_15 |  | Section Break | 0 | 0 | 0 |  |  |
| scan_barcode | Scan Barcode | Data / Barcode | 0 | 0 | 0 |  |  |
| column_break_13 |  | Column Break | 0 | 0 | 0 |  |  |
| scan_mode | Scan Mode | Check | 0 | 0 | 0 | 0 |  |
| prompt_qty | Prompt Qty | Check | 0 | 0 | 0 | 0 |  |
| customer_name | Customer Name | Data | 0 | 1 | 0 |  | depends_on=eval:doc.purpose==='Delivery' && doc.customer; fetch_from=customer.customer_name |
| status | Status | Select / Draft / Open / Partly Delivered / Completed / Cancelled | 1 | 1 | 1 | Draft |  |
| consider_rejected_warehouses | Consider Rejected Warehouses | Check | 0 | 0 | 0 | 0 |  |
| pick_manually | Pick Manually | Check | 0 | 0 | 0 | 0 |  |
| ignore_pricing_rule | Ignore Pricing Rule | Check | 0 | 0 | 0 | 0 |  |
| status_section | Status | Section Break | 0 | 0 | 0 |  |  |
| delivery_status | Delivery Status | Select / Not Delivered / Fully Delivered / Partly Delivered | 0 | 0 | 1 |  |  |
| per_delivered | % Delivered | Percent | 0 | 1 | 0 |  | depends_on=eval:!doc.__islocal && doc.purpose === "Delivery" |
| column_break_qyam |  | Column Break | 0 | 0 | 0 |  |  |

Permissions [{"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "export": 1, "print": 1, "read": 1, "report": 1, "role": "Stock Manager", "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "export": 1, "print": 1, "read": 1, "report": 1, "role": "Stock User", "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "export": 1, "print": 1, "read": 1, "report": 1, "role": "Manufacturing Manager", "share": 1, "submit": 1, "write": 1}, {"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "export": 1, "print": 1, "read": 1, "report": 1, "role": "Manufacturing User", "share": 1, "submit": 1, "write": 1}].

- `apps/erpnext/erpnext/stock/doctype/pick_list/pick_list.py`
  - Class `PickList` (L35), bases `TransactionBase`.
    - `onload` L69
    - `validate` L77
    - `before_save` L84
    - `validate_stock_qty` L92
    - `check_serial_no_status` L135
    - `validate_with_previous_doc` L158
    - `validate_sales_order_percentage` L170
    - `before_submit` L181
    - `validate_sales_order` L185
    - `validate_picked_items` L204
    - `on_submit` L218
    - `validate_expired_batches` L226
    - `make_bundle_using_old_serial_batch_fields` L253
    - `on_update_after_submit` L283
    - `on_cancel` L290
    - `delink_serial_and_batch_bundle` L303
    - `on_update` L319
    - `linked_serial_and_batch_bundle` L323
    - `on_trash` L330
    - `remove_serial_and_batch_bundle` L333
    - `validate_serial_and_batch_bundle` L338
    - `update_status` L345
    - `stock_entry_exists` L351
    - `update_reference_qty` L360
    - `update_packed_items_qty` L376
    - `update_sales_order_item_qty` L393
    - `update_sales_order_picking_status` L410
    - `create_stock_reservation_entries` L420
    - `cancel_stock_reservation_entries` L447
    - `validate_picked_qty` L458
    - `set_item_locations` L472
    - `aggregate_item_qty` L564
    - `validate_for_qty` L605
    - `before_print` L611
    - `group_similar_items` L615
    - `update_bundle_picked_qty` L639
    - `get_picked_items_details` L654
    - `update_picked_item_from_current_pick_list` L703
    - `_get_pick_list_items` L725
    - `_get_product_bundles` L760
    - `_get_product_bundle_qty_map` L774
    - `_compute_picked_qty_for_bundle` L782
    - `has_unreserved_stock` L796
    - `has_reserved_stock` L808
  - Function `update_pick_list_status` L821
  - Function `get_picked_items_qty` L827
  - Function `validate_item_locations` L858
  - Function `get_items_with_location_and_quantity` L863
  - Function `get_available_item_locations` L918
  - Function `get_locations_based_on_required_qty` L973
  - Function `validate_picked_materials` L988
  - Function `filter_locations_by_picked_materials` L1014
  - Function `get_available_item_locations_for_serial_and_batched_item` L1041
  - Function `get_available_item_locations_for_serialized_item` L1080
  - Function `get_available_item_locations_for_batched_item` L1129
  - Function `get_available_item_locations_for_other_item` L1173
  - Function `create_delivery_note` L1203
  - Function `create_dn_wo_so` L1233
  - Function `create_dn_for_pick_lists` L1253
  - Function `create_dn_with_so` L1289
  - Function `create_dn_from_so` L1304
  - Function `map_pl_locations` L1340
  - Function `add_product_bundles_to_delivery_note` L1375
  - Function `create_stock_entry` L1399
  - Function `get_pending_work_orders` L1425
  - Function `get_item_details` L1445
  - Function `update_delivery_note_item` L1454
  - Function `get_cost_center` L1465
  - Function `set_delivery_note_missing_values` L1474
  - Function `stock_entry_exists` L1480
  - Function `update_stock_entry_based_on_work_order` L1484
  - Function `update_stock_entry_based_on_material_request` L1515
  - Function `update_stock_entry_items_with_no_reference` L1530
  - Function `update_common_item_properties` L1540
  - Function `get_rejected_warehouses` L1554
  - Function `get_pick_list_query` L1567
- `apps/erpnext/erpnext/stock/doctype/pick_list/pick_list.js`
  - L4 `frappe.ui.form.on("Pick List", {`
  - L24 `frm.set_query("warehouse", "locations", () => {`
  - L32 `frm.set_query("parent_warehouse", () => {`
  - L40 `frm.set_query("work_order", () => {`
  - L49 `frm.set_query("material_request", () => {`
  - L57 `frm.set_query("item_code", "locations", () => {`
  - L61 `frm.set_query("batch_no", "locations", (frm, cdt, cdn) => {`
  - L72 `frm.set_query("serial_and_batch_bundle", "locations", (doc, cdt, cdn) => {`
  - L143 `frm.set_df_property("locations", "allow_on_submit", status_completed ? 0 : 1);`
  - L146 `frm.add_custom_button(__("Update Current Stock"), () =>`
  - L151 `frm.add_custom_button(`
  - L157 `frm.add_custom_button(`
  - L167 `frm.add_custom_button(`
  - L175 `frm.add_custom_button(`
  - L187 `frm.add_custom_button(`
  - L222 `frm.set_value("for_qty", data.qty);`
  - L278 `frm.get_items_btn = frm.add_custom_button(__("Get Items"), () => {`
  - L353 `frappe.ui.form.on("Pick List Item", {`
  - L358 `frappe.model.set_value(cdt, cdn, "uom", data.stock_uom);`
  - L359 `frappe.model.set_value(cdt, cdn, "stock_uom", data.stock_uom);`
  - L360 `frappe.model.set_value(cdt, cdn, "conversion_factor", 1);`
  - L369 `frappe.model.set_value(cdt, cdn, "conversion_factor", data.conversion_factor);`
  - L376 `frappe.model.set_value(cdt, cdn, "stock_qty", row.qty * row.conversion_factor);`
  - L381 `frappe.model.set_value(cdt, cdn, "stock_qty", row.qty * row.conversion_factor);`
  - L403 `frappe.model.set_value(item.doctype, item.name, {`

## Quality Inspection

JSON `apps/erpnext/erpnext/stock/doctype/quality_inspection/quality_inspection.json`

DocType settings `is_submittable=1`, `autoname=naming_series:`, `naming_rule=By "Naming Series" field`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| naming_series | Series | Select / MAT-QA-.YYYY.- | 1 | 0 | 0 |  |  |
| report_date | Report Date | Date | 1 | 0 | 0 | Today |  |
| column_break_4 |  | Column Break | 0 | 0 | 0 |  |  |
| inspection_type | Inspection Type | Select /  / Incoming / Outgoing / In Process | 1 | 0 | 0 |  |  |
| reference_type | Reference Type | Select /  / Purchase Receipt / Purchase Invoice / Subcontracting Receipt / Delivery Note / Sales Invoice / Stock Entry / Job Card | 1 | 0 | 0 |  |  |
| reference_name | Reference Name | Dynamic Link / reference_type | 1 | 0 | 0 |  |  |
| section_break_7 |  | Section Break | 0 | 0 | 0 |  |  |
| item_code | Item Code | Link / Item | 1 | 0 | 0 |  |  |
| item_serial_no | Item Serial No | Link / Serial No | 0 | 0 | 0 |  |  |
| batch_no | Batch No | Link / Batch | 0 | 0 | 0 |  |  |
| sample_size | Sample Size | Float | 1 | 0 | 0 |  |  |
| column_break1 |  | Column Break | 0 | 0 | 0 |  |  |
| item_name | Item Name | Data | 0 | 1 | 0 |  | fetch_from=item_code.item_name |
| description | Description | Small Text | 0 | 0 | 0 |  | fetch_from=item_code.description |
| section_break_14 |  | Section Break | 0 | 0 | 0 |  |  |
| inspected_by | Inspected By | Link / User | 1 | 0 | 0 | user |  |
| verified_by | Verified By | Data | 0 | 0 | 0 |  |  |
| bom_no | BOM No | Link / BOM | 0 | 1 | 0 |  |  |
| column_break_17 |  | Column Break | 0 | 0 | 0 |  |  |
| remarks | Remarks | Text | 0 | 0 | 0 |  |  |
| amended_from | Amended From | Link / Quality Inspection | 0 | 1 | 0 |  |  |
| specification_details |  | Section Break / Simple | 0 | 0 | 0 |  |  |
| quality_inspection_template | Quality Inspection Template | Link / Quality Inspection Template | 0 | 0 | 0 |  |  |
| readings | Readings | Table / Quality Inspection Reading | 0 | 0 | 0 |  |  |
| status | Status | Select /  / Accepted / Rejected | 1 | 0 | 0 | Accepted |  |
| manual_inspection | Manual Inspection | Check | 0 | 0 | 0 | 0 |  |
| child_row_reference | Child Row Reference | Data | 0 | 1 | 1 |  |  |
| company | Company | Link / Company | 0 | 0 | 0 |  |  |
| print_settings_section | Print Settings | Section Break | 0 | 0 | 0 |  |  |
| letter_head | Letter Head | Link / Letter Head | 0 | 0 | 0 |  | fetch_from=company.default_letter_head; fetch_if_empty=1 |

Permissions [{"amend": 1, "cancel": 1, "create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Quality Manager", "share": 1, "submit": 1, "write": 1}].

- `apps/erpnext/erpnext/stock/doctype/quality_inspection/quality_inspection.py`
  - Class `QualityInspection` (L16), bases `Document`.
    - `validate` L63
    - `set_company` L83
    - `set_child_row_reference` L89
    - `validate_inspection_required` L120
    - `before_submit` L144
    - `get_item_specification_details` L148
    - `get_quality_inspection_template` L168
    - `on_update` L179
    - `on_submit` L187
    - `on_cancel` L194
    - `on_trash` L199
    - `validate_readings_status_mandatory` L202
    - `update_qc_reference` L207
    - `inspect_and_set_status` L256
    - `set_status_based_on_acceptance_values` L275
    - `min_max_criteria_passed` L284
    - `set_status_based_on_acceptance_formula` L298
    - `get_formula_evaluation_data` L325
    - `calculate_mean` L342
  - Function `item_query` L359
  - Function `quality_inspection_query` L415
  - Function `make_quality_inspection` L432
  - Function `parse_float` L454
- `apps/erpnext/erpnext/stock/doctype/quality_inspection/quality_inspection.js`
  - L6 `frappe.ui.form.on("Quality Inspection", {`
  - L13 `frm.set_value("company", frappe.defaults.get_default("company"));`
  - L18 `frm.set_query("reference_name", function (doc) {`
  - L30 `frm.set_query("batch_no", function () {`
  - L39 `frm.set_query("item_serial_no", function () {`
  - L50 `frm.set_query("item_code", function (doc) {`
  - L82 `return frm.call({`
  - L94 `return frm.call({`

## Batch

JSON `apps/erpnext/erpnext/stock/doctype/batch/batch.json`

DocType settings `autoname=field:batch_id`, `title_field=batch_id`, `naming_rule=By fieldname`, `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| disabled | Disabled | Check | 0 | 0 | 0 | 0 |  |
| batch_id | Batch ID | Data | 1 | 0 | 0 |  | depends_on=eval:doc.__islocal |
| item | Item | Link / Item | 1 | 0 | 0 |  | read_only_depends_on=eval:!doc.__islocal |
| image | image | Attach Image | 0 | 0 | 1 |  |  |
| parent_batch | Parent Batch | Link / Batch | 0 | 1 | 0 |  | depends_on=eval:doc.parent_batch |
| manufacturing_date | Manufacturing Date | Date | 0 | 0 | 0 | Today |  |
| column_break_3 |  | Column Break | 0 | 0 | 0 |  |  |
| expiry_date | Expiry Date | Date | 0 | 0 | 0 |  |  |
| source | Source | Section Break | 0 | 0 | 0 |  |  |
| supplier | Supplier | Link / Supplier | 0 | 1 | 0 |  |  |
| column_break_9 |  | Column Break | 0 | 0 | 0 |  |  |
| reference_doctype | Source Document Type | Link / DocType | 0 | 1 | 0 |  |  |
| reference_name | Source Document Name | Dynamic Link / reference_doctype | 0 | 1 | 0 |  |  |
| section_break_7 |  | Section Break | 0 | 0 | 0 |  |  |
| description | Batch Description | Small Text | 0 | 0 | 0 |  |  |
| sb_disabled |  | Section Break | 0 | 0 | 0 |  |  |
| sb_batch | Batch Details | Section Break | 0 | 0 | 0 |  |  |
| item_name | Item Name | Data | 0 | 1 | 0 |  | fetch_from=item.item_name |
| batch_qty | Batch Quantity | Float | 0 | 1 | 0 |  |  |
| stock_uom | Batch UOM | Link / UOM | 0 | 1 | 0 |  | fetch_from=item.stock_uom |
| manufacturing_section | Manufacturing | Section Break | 0 | 0 | 0 |  |  |
| qty_to_produce | Qty To Produce | Float | 0 | 1 | 0 |  |  |
| column_break_23 |  | Column Break | 0 | 0 | 0 |  |  |
| produced_qty | Produced Qty | Float | 0 | 1 | 0 |  |  |
| column_break_24 |  | Column Break | 0 | 0 | 0 |  |  |
| use_batchwise_valuation | Use Batch-wise Valuation | Check | 0 | 1 | 0 | 0 |  |

Permissions [{"create": 1, "delete": 1, "email": 1, "export": 1, "import": 1, "print": 1, "read": 1, "report": 1, "role": "Item Manager", "set_user_permissions": 1, "share": 1, "write": 1}].

- `apps/erpnext/erpnext/stock/doctype/batch/batch.py`
  - Class `UnableToSelectBatchError` (L17), bases `frappe.ValidationError`.
  - Function `get_name_from_hash` L21
  - Function `batch_uses_naming_series` L35
  - Function `_get_batch_prefix` L44
  - Function `_make_naming_series_key` L59
  - Function `get_batch_naming_series` L73
  - Class `Batch` (L89), bases `Document`.
    - `autoname` L117
    - `onload` L145
    - `after_delete` L148
    - `validate` L151
    - `item_has_batch_enabled` L155
    - `set_batchwise_valuation` L159
    - `before_save` L171
    - `set_expiry_date` L174
    - `get_name_from_naming_series` L202
  - Function `get_batch_qty` L217
  - Function `get_batches_by_oldest` L269
  - Function `split_batch` L278
  - Function `make_batch_bundle` L328
  - Function `get_batches` L360
  - Function `validate_serial_no_with_batch` L403
  - Function `make_batch` L417
  - Function `get_pos_reserved_batch_qty` L424
  - Function `get_available_batches` L455
  - Function `get_batch_no` L476
- `apps/erpnext/erpnext/stock/doctype/batch/batch.js`
  - L4 `frappe.ui.form.on("Batch", {`
  - L6 `frm.set_query("item", () => {`
  - L18 `frm.add_custom_button(__("View Ledger"), () => {`
  - L38 `frm.set_value(`
  - L183 `frappe.ui.form.on("Batch", "manufacturing_date", function (frm) {`
  - L187 `frm.set_value(`

## Serial No

JSON `apps/erpnext/erpnext/stock/doctype/serial_no/serial_no.json`

DocType settings `autoname=field:serial_no`, `naming_rule=By fieldname`, `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| details |  | Section Break | 0 | 0 | 0 |  |  |
| column_break0 |  | Column Break | 0 | 0 | 0 |  |  |
| serial_no | Serial No | Data | 1 | 0 | 0 |  |  |
| item_code | Item Code | Link / Item | 1 | 0 | 0 |  |  |
| column_break1 |  | Column Break | 0 | 0 | 0 |  |  |
| item_name | Item Name | Data | 0 | 1 | 0 |  | fetch_from=item_code.item_name; fetch_if_empty=1 |
| description | Description | Text | 0 | 1 | 0 |  | fetch_from=item_code.description |
| item_group | Item Group | Link / Item Group | 0 | 1 | 0 |  |  |
| brand | Brand | Link / Brand | 0 | 1 | 0 |  |  |
| asset_details | Asset Details | Section Break | 0 | 0 | 0 |  |  |
| asset | Asset | Link / Asset | 0 | 1 | 0 |  |  |
| asset_status | Asset Status | Select /  / Issue / Receipt / Transfer | 0 | 1 | 0 |  | depends_on=asset |
| column_break_24 |  | Column Break | 0 | 0 | 0 |  |  |
| location | Location | Link / Location | 0 | 1 | 0 |  |  |
| employee | Employee | Link / Employee | 0 | 1 | 0 |  |  |
| warranty_amc_details | Warranty / AMC Details | Section Break | 0 | 0 | 0 |  |  |
| column_break6 |  | Column Break | 0 | 0 | 0 |  |  |
| maintenance_status | Maintenance Status | Select /  / Under Warranty / Out of Warranty / Under AMC / Out of AMC | 0 | 1 | 0 |  |  |
| warranty_period | Warranty Period (Days) | Int | 0 | 1 | 0 |  | fetch_from=item_code.warranty_period |
| column_break7 |  | Column Break | 0 | 0 | 0 |  |  |
| warranty_expiry_date | Warranty Expiry Date | Date | 0 | 0 | 0 |  |  |
| amc_expiry_date | AMC Expiry Date | Date | 0 | 0 | 0 |  |  |
| more_info | More Information | Section Break | 0 | 0 | 0 |  |  |
| company | Company | Link / Company | 1 | 0 | 0 |  |  |
| work_order | Work Order | Link / Work Order | 0 | 0 | 0 |  |  |
| warehouse | Warehouse | Link / Warehouse | 0 | 1 | 0 |  |  |
| batch_no | Batch No | Link / Batch | 0 | 1 | 0 |  |  |
| purchase_rate | Incoming Rate | Float | 0 | 1 | 0 |  |  |
| status | Status | Select /  / Active / Inactive / Consumed / Delivered / Expired | 0 | 1 | 0 |  |  |
| column_break_2cmm |  | Column Break | 0 | 0 | 0 |  |  |
| purchase_document_no | Creation Document No | Data | 0 | 1 | 0 |  |  |
| customer | Customer | Link / Customer | 0 | 1 | 0 |  |  |

Permissions [{"create": 1, "delete": 1, "email": 1, "print": 1, "read": 1, "report": 1, "role": "Item Manager", "share": 1, "write": 1}, {"create": 1, "delete": 1, "email": 1, "export": 1, "import": 1, "print": 1, "read": 1, "report": 1, "role": "Stock Manager", "write": 1}, {"email": 1, "print": 1, "read": 1, "report": 1, "role": "Stock User"}].

- `apps/erpnext/erpnext/stock/doctype/serial_no/serial_no.py`
  - Class `SerialNoCannotCreateDirectError` (L16), bases `ValidationError`.
  - Class `SerialNoCannotCannotChangeError` (L20), bases `ValidationError`.
  - Class `SerialNoWarehouseError` (L24), bases `ValidationError`.
  - Class `SerialNo` (L28), bases `StockController`.
    - `__init__` L61
    - `validate` L65
    - `validate_warehouse` L77
    - `set_maintenance_status` L85
    - `on_trash` L101
  - Function `get_available_serial_nos` L122
  - Function `get_new_serial_number` L130
  - Function `get_items_html` L137
  - Function `get_serial_nos` L146
  - Function `get_serial_nos_from_sle_list` L153
  - Function `clean_serial_no_string` L164
  - Function `update_maintenance_status` L172
  - Function `auto_fetch_serial_number` L185
  - Function `get_pos_reserved_serial_nos` L222
  - Function `fetch_serial_numbers` L260
  - Function `get_serial_nos_for_outward` L294
- `apps/erpnext/erpnext/stock/doctype/serial_no/serial_no.js`
  - L13 `cur_frm.set_query("item_code", function () {`
  - L18 `frappe.ui.form.on("Serial No", "refresh", function (frm) {`
  - L22 `frappe.ui.form.on("Serial No", {`
  - L28 `frm.add_custom_button(__("View Ledgers"), () => {`

## Warehouse

JSON `apps/erpnext/erpnext/stock/doctype/warehouse/warehouse.json`

DocType settings `track_changes=1`.

| Field | Label | Type / link or options | Required | Read-only | Hidden | Default | Conditions / fetch |
|---|---|---|---|---|---|---|---|
| warehouse_detail | Warehouse Detail | Section Break | 0 | 0 | 0 |  |  |
| warehouse_name | Warehouse Name | Data | 1 | 0 | 0 |  |  |
| is_group | Is Group Warehouse | Check | 0 | 0 | 0 | 0 |  |
| company | Company | Link / Company | 1 | 0 | 0 |  | read_only_depends_on=eval: !doc.__islocal |
| disabled | Disabled | Check | 0 | 0 | 1 | 0 |  |
| column_break_4 |  | Column Break | 0 | 0 | 0 |  |  |
| account | Account | Link / Account | 0 | 0 | 0 |  |  |
| address_and_contact | Address and Contact | Section Break | 0 | 0 | 0 |  | depends_on=eval:!doc.__islocal |
| address_html | Address HTML | HTML | 0 | 0 | 0 |  |  |
| column_break_10 |  | Column Break | 0 | 0 | 0 |  |  |
| contact_html | Contact HTML | HTML | 0 | 0 | 0 |  |  |
| warehouse_contact_info | Warehouse Contact Info | Section Break | 0 | 0 | 0 |  |  |
| email_id | Email Address | Data | 0 | 0 | 1 |  |  |
| phone_no | Phone No | Data / Phone | 0 | 0 | 0 |  |  |
| mobile_no | Mobile No | Data / Phone | 0 | 0 | 0 |  |  |
| column_break0 |  | Column Break | 0 | 0 | 0 |  |  |
| address_line_1 | Address Line 1 | Data | 0 | 0 | 0 |  |  |
| address_line_2 | Address Line 2 | Data | 0 | 0 | 0 |  |  |
| city | City | Data | 0 | 0 | 0 |  |  |
| state | State/Province | Data | 0 | 0 | 0 |  |  |
| pin | PIN | Data | 0 | 0 | 0 |  |  |
| tree_details | Tree Details | Section Break | 0 | 0 | 0 |  |  |
| parent_warehouse | Parent Warehouse | Link / Warehouse | 0 | 0 | 0 |  |  |
| lft | lft | Int | 0 | 1 | 1 |  |  |
| rgt | rgt | Int | 0 | 1 | 1 |  |  |
| old_parent | Old Parent | Link / Warehouse | 0 | 1 | 1 |  |  |
| warehouse_type | Warehouse Type | Link / Warehouse Type | 0 | 0 | 0 |  | depends_on=eval:(!doc.is_group); |
| column_break_3 |  | Section Break | 0 | 0 | 0 |  |  |
| default_in_transit_warehouse | Default In-Transit Warehouse | Link / Warehouse | 0 | 0 | 0 |  | depends_on=eval: doc.warehouse_type !== 'Transit'; |
| transit_section | Transit | Section Break | 0 | 0 | 0 |  |  |
| column_break_qajx |  | Column Break | 0 | 0 | 0 |  |  |
| is_rejected_warehouse | Is Rejected Warehouse | Check | 0 | 0 | 0 | 0 |  |

Permissions [{"create": 1, "delete": 1, "email": 1, "export": 1, "import": 1, "print": 1, "read": 1, "report": 1, "role": "Item Manager", "share": 1, "write": 1}, {"email": 1, "print": 1, "read": 1, "report": 1, "role": "Stock User"}, {"email": 1, "print": 1, "read": 1, "report": 1, "role": "Sales User"}, {"email": 1, "print": 1, "read": 1, "report": 1, "role": "Purchase User"}, {"email": 1, "print": 1, "read": 1, "report": 1, "role": "Accounts User"}, {"read": 1, "role": "Manufacturing User"}].

- `apps/erpnext/erpnext/stock/doctype/warehouse/warehouse.py`
  - Class `Warehouse` (L14), bases `NestedSet`.
    - `autoname` L46
    - `onload` L55
    - `validate` L64
    - `on_update` L67
    - `update_nsm_model` L70
    - `on_trash` L73
    - `warn_about_multiple_warehouse_account` L101
    - `check_if_sle_exists` L148
    - `check_if_child_exists` L151
    - `convert_to_group_or_ledger` L154
    - `convert_to_ledger` L160
    - `convert_to_group` L170
    - `unlink_from_items` L178
  - Function `get_children` L183
  - Function `add_node` L197
  - Function `convert_to_group_or_ledger` L209
  - Function `get_child_warehouses` L215
  - Function `get_warehouses_based_on_account` L222
  - Function `apply_warehouse_filter` L244
- `apps/erpnext/erpnext/stock/doctype/warehouse/warehouse.js`
  - L4 `frappe.ui.form.on("Warehouse", {`
  - L6 `frm.set_query("default_in_transit_warehouse", function (doc) {`
  - L16 `frm.set_query("parent_warehouse", function (doc) {`
  - L25 `frm.set_query("account", function (doc) {`
  - L45 `frm.add_custom_button(__(enable_toggle), () => {`
  - L46 `frm.set_value("disabled", 1 - frm.doc.disabled);`
  - L50 `frm.add_custom_button(`
  - L61 `frm.add_custom_button(__("Stock Balance"), function () {`
  - L77 `frm.add_custom_button(__("General Ledger", null, "Warehouse"), function () {`
