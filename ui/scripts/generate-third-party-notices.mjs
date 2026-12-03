import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Distribution evidence from actual installed packages, not an assertion that
// all licenses permit this distribution. Record missing texts for manual review.
const ui = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(readFileSync(resolve(ui,'package-lock.json'),'utf8'));
const records=[];
const chunks=[
  'DECONT — FRONTEND THIRD-PARTY NOTICES',
  'Generated from the exact npm lockfile and installed package files.',
  'Includes installed build-time dependencies for transparency. Backend, OS, OCR models and embedded icon attributions require their separate release inventory.',
  'This file preserves available license/notice texts; it is not legal approval.',
  '',
];
const noticeName = /^(?:licen[cs]e|copying|notice|copyright)(?:[._ -].*|s)?$/i;
for (const [path, metadata] of Object.entries(lock.packages).sort(([a],[b])=>a.localeCompare(b))) {
  if (!path) continue;
  const dir=resolve(ui,path);
  if (!existsSync(resolve(dir,'package.json'))) continue; // optional dependency absent on this platform
  const pkg=JSON.parse(readFileSync(resolve(dir,'package.json'),'utf8'));
  const names=readdirSync(dir,{withFileTypes:true}).filter(x=>x.isFile()&&noticeName.test(x.name)).map(x=>x.name).sort();
  if (existsSync(resolve(dir,'LICENSES'))) {
    try { for(const entry of readdirSync(resolve(dir,'LICENSES'),{withFileTypes:true})) if(entry.isFile())names.push('LICENSES/'+entry.name); } catch {}
  }
  const item={name:pkg.name,version:pkg.version,license:pkg.license??metadata.license??'UNKNOWN',developmentOnly:!!metadata.dev,noticeFiles:names};
  records.push(item);
  chunks.push('='.repeat(72), item.name+' @ '+item.version, 'Declared license: '+JSON.stringify(item.license), '');
  if (!names.length) chunks.push('No local license/notice file found — verify upstream text and obligations.', '');
  for (const name of names) chunks.push('--- '+name+' ---',readFileSync(resolve(dir,name),'utf8'),'');
}
chunks.push('Embedded icon assets: local Tabler Icons, distributed under MIT; see https://github.com/tabler/tabler-icons/blob/main/LICENSE. Preserve the upstream copyright and license in the release evidence.','');
const out=resolve(ui,'../server/wwwroot/legal-assets');
mkdirSync(out,{recursive:true});
writeFileSync(resolve(out,'frontend-notices.txt'),chunks.join('\n'),'utf8');
writeFileSync(resolve(out,'frontend-inventory.json'),JSON.stringify({scope:'installed npm packages only',packages:records,missingLocalNotices:records.filter(x=>!x.noticeFiles.length).map(x=>x.name+'@'+x.version)},null,2)+'\n','utf8');
console.log('Frontend legal inventory generated:',records.length,'installed packages');
