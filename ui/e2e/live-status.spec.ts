import { expect,test } from '@playwright/test';

test('job and email states update from server reads without refresh buttons or mutations', async ({page}) => {
  const now='2026-02-01T10:00:00Z';
  let jobReads=0,emailReads=0;
  const mutations:string[]=[];
  await page.addInitScript(()=>localStorage.setItem('decont.language','ro'));
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(req.method()!=='GET'){
      mutations.push(req.method()+' '+path);
      return route.fulfill({status:405,json:{ro:'Metodă invalidă',en:'Invalid method'}});
    }
    if(path==='/api/me')return route.fulfill({json:{id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',name:'Status fixture',userName:'fixture',email:'fixture@example.invalid',worker:'TEST',roles:['Admin'],changePassword:false}});
    if(path==='/api/admin/jobs'){
      jobReads++;
      if(jobReads===2)return route.fulfill({status:503,json:{ro:'Server indisponibil',en:'Unavailable'}});
      return route.fulfill({json:[{id:'job',kind:'OcrReport',state:jobReads===1?'Pending':'Completed',attempts:1,due:now,completedAt:jobReads>2?now:null}]});
    }
    if(path==='/api/admin/email'){
      emailReads++;
      return route.fulfill({json:{host:'smtp.example.invalid',port:587,sender:'notify@example.invalid',authentication:true,passwordConfigured:true,configured:true,security:'STARTTLS',baseUrl:'https://example.invalid',testRecipient:'fixture@example.invalid',deliveries:[{id:'mail',state:emailReads===1?'Pending':'Completed',due:now,attempts:1,completedAt:emailReads>1?now:null}]}});
    }
    if(path==='/api/admin/health'||path==='/api/admin/ocr-metrics')return route.fulfill({json:{}});
    if(['/api/reports','/api/masters','/api/notices','/api/directory','/api/configuration/masters','/api/finance/supplier-ocr-templates'].includes(path))return route.fulfill({json:[]});
    return route.fulfill({status:404,json:{ro:'Cerere neașteptată',en:'Unexpected request'}});
  });
  await page.goto('/jobs');
  await expect(page.getByText('Extragere OCR decont · În așteptare',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Actualizează starea',exact:true})).toHaveCount(0);
  await expect(page.getByText('Unele stări nu au putut fi actualizate. Se va reîncerca automat.',{exact:true})).toBeVisible({timeout:12000});
  await expect(page.getByText('Extragere OCR decont · În așteptare',{exact:true})).toBeVisible();
  await expect(page.getByText('Extragere OCR decont · Finalizat',{exact:true})).toBeVisible({timeout:12000});
  await expect(page.getByText('Unele stări nu au putut fi actualizate. Se va reîncerca automat.',{exact:true})).toHaveCount(0);
  await page.goto('/email-settings');
  const history=page.getByRole('region',{name:'Istoric livrări e-mail',exact:true});
  await expect(history.getByText('În așteptare',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Actualizează',exact:true})).toHaveCount(0);
  const oldJobReads=jobReads;
  await expect(history.getByText('Acceptat de serverul SMTP',{exact:true})).toBeVisible({timeout:12000});
  expect(jobReads).toBe(oldJobReads);
  expect(mutations).toEqual([]);
});
