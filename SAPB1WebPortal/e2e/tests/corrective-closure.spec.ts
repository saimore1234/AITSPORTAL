import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

test('New customer to verified corrective call closure',async ({page:p})=>{
  await signIn(p);
  const unique=Date.now().toString();
  const customer="Lakeview Homes "+unique;
  const click=(name:string)=>p.getByRole('button',{name,exact:true}).click();
  const label=(name:string)=>p.getByLabel(name).first();
  const link=(name:string)=>p.getByRole('link',{name,exact:true}).first().click();
  await p.goto('/service/customers');
  await click('New customer');
  await p.getByLabel('Customer name').fill(customer);
  for(let i=0;i<2;i++){
   if(i) await click('Add location');
   for(let [name,v] of Object.entries({'Location':i?'East Wing':'West Wing','Site code':i?'EAS':'WES','Service address':'Building '+(i+1),'Contact person':i?'Alex':'Taylor','Mobile / SMS':'+1202'+unique.slice(-6)+i,'WhatsApp for OTP':'+1202'+unique.slice(-6)+(i+2),'Email':'help'+i+'@example.com'})){
   await p.locator('form').getByLabel(name,{exact:true}).nth(i).fill(v);
   }
  }
  await click('Save customer');
  await link('Register equipment');
  await p.getByLabel('Installed location').selectOption('WES');
  await expect(p.getByLabel('WhatsApp for OTP')).toHaveValue('+1202'+unique.slice(-6)+'2');
  await expect(p.getByLabel('Asset address')).toHaveValue('Building 1');
  for(const [k,v] of Object.entries({orderNo:'PO-'+unique,serial:'RO-W-'+unique,model:'Aqua Max',item:'RO',starts:'2026-01-01',ends:'2035-01-01'}))await p.locator('input[name='+k+']').fill(v);
  await click('Save installed asset');
  await expect(p.getByText('Aqua Max · RO-W-'+unique)).toBeVisible();
  await click('Load installed assets');
  await label('Visit type').selectOption('Corrective');
  await label('Reported fault').fill('Filter leaking');
  await click('Preview schedule');
  await click('Generate schedule');
  await p.getByRole('link',{name:'Open call'}).first().click();
  await label('Internal technician').selectOption('administrator-user');
  await click('Assign technician');
  await p.getByText('GPS unavailable').click();
  await label('Reason').fill('Desktop test');
  await click('Check in with reason');
  for(let n=0;n<1;n++){
  await p.getByLabel('Inspection result').nth(n).selectOption('Serviced');
  await p.getByLabel('Work performed').nth(n).fill('Filter inspected '+(n+1));
  await p.getByRole('button',{name:'Save inspection'}).nth(n).click();
  await expect(p.getByText((n+1)+' of 1 serviced')).toBeVisible();
  }
  await p.setViewportSize({width:820,height:960});
  await p.setViewportSize({width:390,height:960});
  expect(await p.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await p.setViewportSize({width:1440,height:960});
  await p.getByText('GPS unavailable').click();
  await label('Reason').fill('Desktop test');
  await click('Check out with reason');
  await expect(p.getByText(/SMS and WhatsApp are simulated/)).toBeVisible();
  await click('Request WhatsApp OTP');
  await expect(label('Customer OTP')).toBeVisible();
  await click('Demo inbox');
  const msg=await p.getByText(/Completion code/).first().innerText();
  await click('Back');
  await label('Customer OTP').fill(msg.match(/code (\d{6})/)![1]);
  await click('Verify and close');
  await expect(p.getByText('Customer verified')).toBeVisible();
  await p.reload();
  await expect(p.getByText('Customer verified')).toBeVisible();
});
