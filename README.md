# AITSPORTAL

Start with [portal setup](SAPB1WebPortal/README.md) and [Service testing](SAPB1WebPortal/FIELD_SERVICE_DEMO.md).

## Development on Windows

Install the .NET 8 SDK, Node.js with npm and SQL Server LocalDB. Ask your administrator for authorized development configuration. Store credentials outside Git. The main login requires the configured portal and company services.

In Visual Studio open SAPB1WebPortal/backend/SAPB1.Api/SAPB1.Api.csproj and select **Portal Service Test**. Press F5. The API uses HTTPS on localhost port 7010. Only Service records are isolated in LocalDB. Messages are simulated. Other modules still use configured systems.

In a second PowerShell terminal from the repository root run

    Set-Location SAPB1WebPortal/frontend/sap-b1-web
    npm.cmd ci
    $env:VITE_API_BASE_URL='/api'
    npm.cmd run dev

Open the Local URL printed by Vite. For independent feature work create a branch and open a pull request against main. Keep credentials, browser state and customer data out of commits.

## Configure a development company

This checkout intentionally starts with an empty company list. From SAPB1WebPortal/backend/SAPB1.Api use Visual Studio Manage User Secrets. Set PortalDb:ConnectionString, Jwt:Key, CompanyDatabases:Companies:0:Code, CompanyDatabases:Companies:0:Name, CompanyDatabases:Companies:0:ServiceLayerCompanyDb, CompanyDatabases:Companies:0:ServiceLayerUrl and CompanyConnectionStrings:<company code> using authorized development values. Use a new random signing key and a trusted Service Layer certificate. Do not commit real settings. The Vercel API address is a placeholder. Use an approved development database prepared with the portal schema. Portal Service Test creates its Service tables locally.
