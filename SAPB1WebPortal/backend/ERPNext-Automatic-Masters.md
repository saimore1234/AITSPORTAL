# Automatic ERPNext masters

Sending a portal sales or purchase draft first resolves its customer, supplier and item codes in ERPNext. Missing masters are created from the current portal company's SAP master records using the existing ERPNext sync engine. Preview and saving a portal draft do not create anything. The transaction is sent only after all masters resolve.

The company must have an ERPNext company mapping and ReadWrite mode. The user needs create permission and the administrator must enable create for each relevant Sales, Purchasing or Inventory module and for the transaction module. ERPNext API permissions also apply. Existing masters are reused; unresolved links or ambiguous names stop the send. Some masters may have been created if a later ERPNext request fails. Retry after checking the sync status.

Group and territory values must match existing ERPNext links. Where source names differ, configure company-specific defaults in the backend's secure configuration, for example:

```json
{
  "ErpNext": {
    "MasterDefaults": {
      "AOPL": {
        "CustomerGroup": "Commercial",
        "Territory": "India",
        "CustomerType": "Company",
        "SupplierGroup": "Local",
        "SupplierType": "Company",
        "ItemGroup": "Finished Goods",
        "StockUom": "Nos"
      }
    }
  }
}
```

These are example names. Use actual non-group ERPNext records appropriate for the company. Defaults apply to all missing masters for that company. Without a default, the source name must match an existing ERPNext link. CustomerType and SupplierType default to Company; configure the appropriate type when required. ERPNext can still reject additional mandatory fields or invalid group nodes. Review its validation message. No groups, accounts or warehouses are automatically created. ERPNext masters are shared across companies on the connected site.
