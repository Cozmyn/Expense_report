import { expect, test } from '@playwright/test';

test('notification center keeps a real unread count, read actions, filters and live manager queue', async ({page})=>{
  const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const user={id,name:'Inbox fixture',userName:'fixture',email:'fixture@example.invalid',worker:'TEST',roles:['Employee','Manager'],changePassword:false};
  const now='2026-02-01T10:00:00Z';
  const report=(n:number,own:boolean,canApprove:boolean)=>({
    id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),
    employeeId:own?id:'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee',
    employeeName:own?'Inbox fixture':'Employee fixture', number:'INBOX-'+n,
    purpose:'Report '+n,state:'MANAGER_REVIEW',created:now,updated:now,ageDays:n,total:'12.00',personal:'12.00',canApprove,
  });
  const first=report(1,false,true);
  const own=report(2,true,false);
  const next=report(3,false,true);
  const notice=(n:number,report:any,event:string,read=false)=>({
    id:'11111111-0000-4000-8000-'+String(n).padStart(12,'0'),reportId:report.id,reportNumber:report.number,
    reportPurpose:report.purpose,employeeName:report.employeeName,reportState:report.state,event,at:now,read,
  });
  let rows=[first,own],notices=[notice(1,first,'Submitted'),notice(2,own,'PartialApproval'),notice(3,own,'Returned',true)];
  let readAll=0,readOne=0;
  await page.addInitScript(()=>{localStorage.setItem('decont.language','ro');localStorage.setItem('decont.theme','system');});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(req.method()==='GET'){
      if(path==='/api/me')return route.fulfill({json:user});
      if(path==='/api/reports')return route.fulfill({json:rows});
      if(path==='/api/notices')return route.fulfill({json:notices});
      if(path==='/api/masters')return route.fulfill({json:[]});
      if(path==='/api/auth/csrf')return route.fulfill({json:{token:'test-csrf'}});
    }
    if(req.method()==='POST'&&path==='/api/notices/read-all'){
      readAll++;notices=notices.map(n=>({...n,read:true}));return route.fulfill({status:204});
    }
    if(req.method()==='POST'&&/^\/api\/notices\/[^/]+\/read$/.test(path)){
      readOne++;const target=path.split('/')[3];notices=notices.map(n=>n.id===target?{...n,read:true}:n);
      return route.fulfill({status:204});
    }
    return route.fulfill({status:404,json:{ro:'Cerere neașteptată',en:'Unexpected request'}});
  });
  await page.goto('/approvals');
  const pending=page.getByRole('region',{name:'Deconturi de aprobat'});
  const personal=page.getByRole('region',{name:'Deconturile mele'});
  await expect(pending.locator('tbody tr')).toHaveCount(1);
  await expect(personal.locator('tbody tr')).toHaveCount(1);
  await expect(pending).toContainText(first.number);
  await expect(personal).toContainText(own.number);
  await expect(page.locator('[data-nav-id="approvals"] .nav-approval-count')).toHaveText('1');
  const bell=page.getByRole('button',{name:'Notificări',exact:true});
  await expect(page.getByTestId('notification-count')).toHaveText('2');
  await bell.click();
  const inbox=page.locator('#notification-list');
  await expect(inbox.getByRole('button',{name:'Închide notificările',exact:true})).toBeFocused();
  await expect(inbox.locator('.inbox-row')).toHaveCount(3);
  await inbox.getByRole('button',{name:'Necitite (2)',exact:true}).click();
  await expect(inbox.locator('.inbox-row')).toHaveCount(2);
  await inbox.getByRole('button',{name:'Marchează ca citită · INBOX-1',exact:true}).click();
  await expect(inbox.locator('.inbox-row')).toHaveCount(1);
  await expect(page.getByTestId('notification-count')).toHaveText('1');
  expect(readOne).toBe(1);
  await inbox.getByRole('button',{name:'Marchează toate ca citite',exact:true}).click();
  await expect(inbox.getByText('Ai citit toate notificările.',{exact:true})).toBeVisible();
  await expect(page.getByTestId('notification-count')).toHaveCount(0);
  expect(readAll).toBe(1);
  await inbox.getByRole('button',{name:'Toate',exact:true}).click();
  await expect(inbox.locator('[data-read="true"]')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(inbox).toHaveCount(0);
  await expect(bell).toBeFocused();
  // Actual periodic refresh; no navigation or page reload is needed.
  // Switch to a controlled clock before a new page initializes its interval.
  await page.clock.install();
  await page.reload();
  await expect(pending.locator('tbody tr')).toHaveCount(1);
  rows=[...rows,next];notices=[notice(4,next,'Submitted'),...notices];
  await page.clock.fastForward(31000);
  await expect(pending.locator('tbody tr')).toHaveCount(2);
  await expect(personal.locator('tbody tr')).toHaveCount(1);
  await expect(page.getByTestId('notification-count')).toHaveText('1');
  await bell.click();
  await expect(inbox.getByText('Decont nou de aprobat',{exact:true})).toHaveCount(2);
  await expect(inbox).toContainText(next.number);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width+2);
});
