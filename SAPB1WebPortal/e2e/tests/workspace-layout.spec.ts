import {expect,test} from '@playwright/test';
import {signIn} from './helpers';
for (const width of [320,390,820,1440]) {
 test('workspace navigation, filters and calendar at '+width,async({page})=>{
  await page.setViewportSize({width,height:890});
  await signIn(page);
  await page.goto('/service');
  await expect(page.getByRole('heading',{name:'Next seven days'})).toBeVisible();
  if(width<1024)await page.getByRole('button',{name:/^Filters/}).click();
  await page.getByLabel('Search visits').fill('no matching request');
  await expect(page.getByText(/No matching visits/)).toBeVisible();
  await page.getByRole('button',{name:'Clear all'}).click();
  await page.getByRole('navigation',{name:width<1024?'Primary':'Service pages'}).getByText('Calendar').click();
  await expect(page.locator('.visit-calendar button')).toHaveCount(42);
  await page.getByRole('button',{name:'Week',exact:true}).click();
  await expect(page.locator('.visit-calendar button')).toHaveCount(7);
  await page.getByRole('button',{name:'Next period'}).click();
  await page.getByRole('button',{name:'Today',exact:true}).click();
  expect(await page.locator('main').evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  if(width<1024){
   await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'More'}).click();
   await page.getByLabel('Find a page or module').fill('Customer 360');
   await page.getByRole('dialog').getByText('Customer 360°').click();
   await expect(page.getByLabel('Search customers')).toBeVisible();
  }else{
   await expect(page.locator('.nav-slot')).toHaveCount(0);
   await page.getByRole('button',{name:'All Apps'}).click();
   await expect(page.locator('.mega')).toBeVisible();
   await page.keyboard.press('Escape');
  }
 });
}
