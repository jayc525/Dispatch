const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {spawnSync} = require('node:child_process')
process.chdir(path.resolve(__dirname,'..'))
const readme = fs.readFileSync('README.md','utf8')
const preview = fs.readFileSync('docs/preview.html','utf8')
const output = 'docs/screenshots'
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'dispatch-capture-'))
const browsers = [
 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
 'C:/Program Files/Google/Chrome/Application/chrome.exe',
 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].filter(b=>fs.existsSync(b))
const scenes = [
 ['Home','Home page','light',825],
 ['Book','Book a ride','dark',1090],
 ['Track','Track a ride','light',835],
 ['Payment','Simulated checkout','dark',865],
 ['Driver','Driver dashboard','light',830],
 ['Admin','Operations dashboard','dark',915]
]
let gallery='Screens captured from the local preview with sample data. The map shows the offline city diagram.\n'
try {
 for (const [scene,title,mode,height] of scenes){
  const body=preview.split('<template id="'+scene+'">')[1].split('</template>')[0]
  const html=preview.split('<body>')[0].replace('<html>','<html data-theme="'+mode+'">')+'<body>'+body.replace(/(<button [^>]*class="theme-toggle"[^>]*>).*?<\/button>/,'$1'+(mode==='dark'?'Light':'Dark')+'</button>').replace('<p>No rides yet.</p>','')+'</body></html>'
  const file=path.join(temp,scene+'.html')
  const png=path.join(temp,scene+'.png')
  fs.writeFileSync(file,html)
  for(const browser of browsers){
   const result=spawnSync(browser,['--headless','--no-first-run','--disable-background-networking','--disable-gpu','--user-data-dir='+path.join(temp,path.basename(browser)),'--hide-scrollbars','--window-size=1360,'+height,'--screenshot='+png,pathToFileURL(file).href],{windowsHide:true,timeout:25000})
   if(fs.existsSync(png)&&fs.statSync(png).size>10000)break
   console.log(path.basename(browser),'capture unavailable',result.status)
  }
  if(!fs.existsSync(png)||fs.statSync(png).size<10000)throw Error('Could not capture '+scene+'. README unchanged.')
  const bytes=fs.readFileSync(png)
  if(bytes.toString('ascii',1,4)!=='PNG'||bytes.readUInt32BE(16)!==1360)throw Error('Unexpected screenshot dimensions')
  gallery+='\n### '+title+'\n\n!['+title+' in '+mode+' mode]('+output+'/'+scene+'.png)\n'
 }
 fs.mkdirSync(output,{recursive:true})
 for(const [scene] of scenes)fs.copyFileSync(path.join(temp,scene+'.png'),output+'/'+scene+'.png')
 const section='<!-- gallery -->\n'+gallery+'\n<!-- /gallery -->'
 const next=readme.includes('<!-- gallery -->')?readme.replace(/<!-- gallery -->[\s\S]*?<!-- \/gallery -->/,section):readme.replace('## Application preview','## Application preview\n\n'+section)
 fs.writeFileSync('README.md',next)
 console.log('Six screenshot files embedded in README.md')
}finally{
 if(path.dirname(temp)===os.tmpdir() && path.basename(temp).startsWith('dispatch-capture-')){
  try{fs.rmSync(temp,{recursive:true,force:true,maxRetries:3})}catch{}
 }
}
