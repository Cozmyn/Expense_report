import { expect,test } from '@playwright/test';
test('report tables fit their workspace and keep status and total readable on mobile and desktop',async({page},info)=>{
  const user={id:'11111111-2222-4333-8444-555555555555',name:'Worker test',worker:'W1',roles:['Employee'],changePassword:false};
  const rows=Array.from({length:12},(_,i)=>({id:'10000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),number:'Lant'+String(i+1).padStart(5,'0'),purpose:'Report with a longer descriptive purpose '+i,employeeId:user.id,employeeName:user.name,state:'DRAFT',created:'2026-01-01T10:00:00Z',updated:'2026-01-01T10:00:00Z',total:'12345.67',personal:'12345.67',ageDays:1}));
  await page.route('**/api/**',async route=>{
    const p=new URL(route.request().url()).pathname;
    if(p==='/api/me')return route.fulfill({json:user});
    if(p==='/api/reports')return route.fulfill({json:rows});
    return route.fulfill({json:[]});
  });
  await page.goto('/reports');
  await expect(page.getByRole('region',{name:'Lista deconturilor'})).toBeVisible();
  for(const width of [1440,1024,760,390,320]){
    await page.setViewportSize({width,height:900});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
    await expect.poll(()=>page.locator('.lm-main table:visible').evaluateAll(tables=>tables.every(table=>table.scrollWidth<=table.clientWidth+2&&table.parentElement!.scrollWidth<=table.parentElement!.clientWidth+2))).toBe(true);
    await page.screenshot({path:info.outputPath('fit-'+width+'.png'),fullPage:true});
  }
});
