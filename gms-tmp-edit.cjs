const fs=require('fs');
const [,,file,...pairs]=process.argv;
let s=fs.readFileSync(file,'utf8');const crlf=s.includes('\r\n');s=s.replace(/\r\n/g,'\n');
const edits=JSON.parse(fs.readFileSync(pairs[0],'utf8'));
for(const [a,b] of edits){if(!s.includes(a)){console.error('MISSING in '+file+': '+a.slice(0,80));process.exit(1);}s=s.replace(a,()=>b);}
if(crlf)s=s.replace(/\n/g,'\r\n');fs.writeFileSync(file,s);console.log('ok',file);
