const puppeteer = require('../messaging/node_modules/puppeteer')
const assert = require('node:assert/strict')
const base = process.env.AITS_TEST_URL || 'http://127.0.0.1:5394'
;(async()=>{
  const browser=await puppeteer.launch({headless:true,executablePath:process.env.AITS_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',timeout:90000})
  try {
    const page=await browser.newPage()
    page.setDefaultTimeout(90000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    for(const width of [360,1366]){
      await page.setViewport({width,height:800})
      await page.goto(base+'/login',{waitUntil:'domcontentloaded'})
      await page.waitForSelector('a[href="/login?mode=technician"]',{visible:true})
      assert.deepEqual(await page.$$eval('a.ae-option', links=>links.map(a=>a.getAttribute('href'))),
        ['/login?mode=company','/customer','/login?mode=technician'])
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Login overflow '+width)
      await page.click('a[href="/login?mode=technician"]')
      await page.waitForSelector('input[autocomplete="current-password"]',{visible:true})
      await page.waitForSelector('input[autocomplete="username"]',{visible:true})
      console.log(width,'role selection and technician form passed')
      await page.goto(base+'/customer',{waitUntil:'domcontentloaded'})
      await page.waitForSelector('.cx-auth input[type=tel]',{visible:true})
      await page.waitForFunction(()=>document.querySelector('.cx-auth input[autocomplete="organization"]')?.value==='AITS')
      assert.ok(await page.evaluate(()=>{
        const row=document.querySelector('.cx-phone-row')
        const input=row.querySelector('input[type=tel]').getBoundingClientRect()
        const dial=row.querySelector('button').getBoundingClientRect()
        return row.innerText.includes('IND +91') && !row.innerText.includes('India')
          && input.left>=dial.right-1 && input.width>=120 && Math.abs(input.y+input.height/2-dial.y-dial.height/2)<2
      }))
      await page.click('.cx-auth button[aria-expanded]')
      await page.type('input[aria-label="Search countries"]','United States')
      await page.waitForSelector('button::-p-text(USA +1)',{timeout:5000})
      await page.click('button::-p-text(USA +1)')
      await page.waitForFunction(()=>document.querySelector('.cx-phone-row').innerText.includes('USA +1'),{timeout:5000})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Customer overflow '+width)
      console.log(width,'customer form, India default and country search passed')
    }
    assert.deepEqual(errors,[])
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
