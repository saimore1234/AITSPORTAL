import {expect,test} from '@playwright/test'
import {signIn,signInAs} from './helpers'

test('desktop menus cover drawer routes at each responsive breakpoint',async({page})=>{
 await signIn(page)
 await page.goto('/service/calendar')
 await expect(page.locator('.planner')).toBeVisible()
 const apps=page.getByRole('button',{name:'All Apps'})
 const drawer=page.locator('.portal-side')
 const links=(selector:string)=>page.locator(selector).evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href')))
 await apps.click()
 const routes=new Set(await links('.mega a'))
 expect(routes.has('/service/calendar')).toBe(true)
 await page.keyboard.press('Escape')
 for(const [width,height] of [[1920,1080],[1536,864],[1366,768],[1280,720],[1024,768],[768,1024],[390,844],[360,800]]){
  await page.setViewportSize({width,height})
  if(width>=1024){
   await expect(drawer).toHaveCount(0)
   await expect(apps).toBeVisible()
   await expect.poll(()=>page.locator('.top-row,main,.portal-top').evaluateAll(rows=>Math.max(...rows.map(r=>r.scrollWidth-r.clientWidth)))).toBeLessThanOrEqual(1)
   const more=page.getByRole('navigation',{name:'Modules',exact:true}).getByRole('button',{name:'More',exact:true})
   if(await more.isVisible()){
    await more.click()
    await expect(page.locator('.mega a').first()).toBeVisible()
    await page.locator('main').click({position:{x:2,y:8},force:true})
    await page.keyboard.press('Escape')
   }
  }else{
   await page.getByLabel('Open navigation',{exact:true}).click()
   await expect(drawer).toBeVisible()
   await page.getByLabel('Search sidebar').fill(' ')
   await page.getByLabel('Close navigation').click()
   await expect(drawer).toBeHidden()
   await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'More'}).click()
   for(const url of await links('.browse-list a'))expect(routes.has(url),String(url)).toBeTruthy()
   await page.getByLabel('Close menu',{exact:true}).click()
   await expect.poll(()=>page.locator('main').evaluate(m=>m.scrollWidth-m.clientWidth)).toBeLessThanOrEqual(1)
  }
 }
})

test('restricted navigation follows the same permissions across layouts',async({page})=>{
 await signInAs(page,'MrpViewer')
 await page.getByRole('button',{name:'All Apps'}).click()
 await expect(page.locator('.mega a[href="/administration/users"]')).toHaveCount(0)
 await expect(page.locator('.mega a[href^="/ppc"]').first()).toBeVisible()
 await page.keyboard.press('Escape')
 await page.setViewportSize({width:390,height:844})
 await page.getByLabel('Open navigation',{exact:true}).click()
 await page.getByLabel('Search sidebar').fill('Users')
 await expect(page.locator('.side-results a[href="/administration/users"]')).toHaveCount(0)
})
