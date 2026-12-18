# Service acceptance test

Use the Portal Service Test profile with isolated LocalDB and an authorized account that can create and assign visits. Confirm the Portal test banner and simulated messaging before entering synthetic numbers. Stop if either is missing. Other modules may access company systems.

1. Open Service > Customer 360 > New customer. Use a unique TEST name. Add a location, site code, address, contact, unique mobile and WhatsApp numbers and email. Save customer. Reusing another customer's phone should be rejected.
2. Choose Register equipment. Select the location and verify its contact and address. Enter a unique portal order reference, item, model, serial number and coverage dates including the visit date. Save installed asset.
3. In the AMC planner choose the customer and order, Load installed assets and choose Corrective as the visit type. Select the affected asset, visit date and reported fault. Preview schedule, check one visit, then Generate schedule once. Record the request number and Open call.
4. Assign your own active internal account for a solo test. Enter a separate technician mobile. Check the Assignment Board and Service Calls for the same request.
5. As the assigned user, check in with location or use GPS unavailable and enter a reason. Set each inspection to Serviced, record work performed and Save inspection. Check out with location or a reason.
6. Request WhatsApp OTP. In Demo inbox > Customer read the latest matching completion code. Go Back. Try one incorrect code and confirm the call stays open. Enter the correct code and choose Verify and close. Expect Customer verified after reloading. Confirm the closed call in customer history.
7. Separately repeat step 3 with Preventive, a first visit, frequency, count and end date. Verify the preview before generating and compare the Maintenance Calendar with planned visits.

The corrective call is the service ticket. This test covers staff entry. It does not validate customer self-service, real phone delivery or production deployment. The isolated browser regression is in e2e/tests/corrective-closure.spec.ts.
