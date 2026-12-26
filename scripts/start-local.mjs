import {spawn,spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import net from 'node:net';
import os from 'node:os';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const windows=process.platform==='win32';
const run=(exe,args,opts={})=>spawnSync(exe,args,{encoding:'utf8',windowsHide:true,...opts});
function checkVersion(exe,args,major,minor=0){
  if(!exe)return false;
  const r=run(exe,args);
  const m=(r.stdout+' '+r.stderr).match(/(?:Python|Blender)\s+(\d+)\.(\d+)/);
  return r.status===0&&m&&(Number(m[1])>major||(Number(m[1])===major&&Number(m[2])>=minor));
}
async function pythonPath(){
  const candidates=[process.env.PYTHON,'python','python3'];
  if(windows){const py=run('py',['-3','-c','import sys; print(sys.executable)']);if(py.status===0)candidates.unshift(py.stdout.trim());}
  return candidates.find(x=>checkVersion(x,['--version'],3,11));
}
async function blenderPath(){
  const candidates=[process.env.BLENDER,'blender'];
  if(windows){
   for(const base of [process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean)){
    const dir=path.join(base,'Blender Foundation');
    try{const names=(await fs.readdir(dir)).filter(n=>n.startsWith('Blender')).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}));for(const n of names)candidates.push(path.join(dir,n,'blender.exe'));}catch{}
   }
  }
  if(process.platform==='darwin')candidates.push('/Applications/Blender.app/Contents/MacOS/Blender');
  return candidates.find(x=>checkVersion(x,['--version'],4,3));
}
async function freePort(preferred){
 return new Promise((resolve,reject)=>{
  const s=net.createServer();s.once('error',()=>preferred===0?reject(Error('No se pudo encontrar un puerto libre')):freePort(0).then(resolve,reject));s.listen(preferred,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
 });
}
async function main(){
 if(Number(process.versions.node.split('.')[0])<22)throw Error('Instala Node.js 22 o superior: https://nodejs.org/');
 const python=await pythonPath();if(!python)throw Error('Instala Python 3.11 o superior: https://www.python.org/downloads/ (activa Add Python to PATH).');
 const blender=await blenderPath();if(!blender)throw Error('Instala Blender 4.3 o superior: https://www.blender.org/download/ (si usas una ruta personalizada, define BLENDER).');
 const pipeline=path.join(root,'pipeline'),lock=await fs.readFile(path.join(pipeline,'package-lock.json'));
 const digest=createHash('sha256').update(lock).digest('hex'),stamp=path.join(pipeline,'node_modules','.panel-lock-hash');
 const cli=path.join(pipeline,'node_modules','@gltf-transform','cli','bin','cli.js');
 let install=true;try{await fs.access(cli);install=(await fs.readFile(stamp,'utf8')).trim()!==digest;}catch{}
 if(install){
  console.log('Instalando dependencias de conversion (solo la primera vez o al actualizar)...');
  const result=windows?run('cmd.exe',['/d','/c','npm ci --omit=dev'],{cwd:pipeline,stdio:'inherit'}):run('npm',['ci','--omit=dev'],{cwd:pipeline,stdio:'inherit'});
  if(result.status!==0)throw Error('No se pudieron instalar las dependencias. Comprueba tu conexion a Internet y npm.');
  await fs.writeFile(stamp,digest);
 }
 const port=await freePort(8080),url='http://127.0.0.1:'+port,token=randomBytes(24).toString('hex');
 console.log('\nPANEL 3D: '+url+'\nClave privada para esta sesion: '+token+'\nMantén esta ventana abierta mientras produces recorridos.\n');
 const privateConfig=path.join(os.homedir(),'.panel-3d-r2.env');
 try{process.loadEnvFile(privateConfig);console.log('Configuración privada de Cloudflare cargada.')}catch(e){if(e.code!=='ENOENT')throw Error('No se pudo leer el archivo privado de Cloudflare.');}
 const env={...process.env,HOST:'127.0.0.1',PORT:String(port),PUBLIC_ORIGIN:url,HTTPS:'0',ADMIN_TOKEN:token,PYTHON:python,BLENDER:blender};
 const server=spawn(process.execPath,[path.join(root,'server','server.mjs')],{cwd:root,env,stdio:['inherit','pipe','inherit']});
 let opened=false;server.stdout.on('data',chunk=>{
  process.stdout.write(chunk);
  if(!opened&&String(chunk).includes('http://127.0.0.1:')){opened=true;
   const args=windows?['/d','/c','start','',url]:process.platform==='darwin'?[url]:[url];
   const browser=spawn(windows?'cmd.exe':process.platform==='darwin'?'open':'xdg-open',args,{stdio:'ignore',windowsHide:true});
   browser.on('error',()=>console.log('Abre manualmente: '+url));browser.unref();
  }
 });
 server.on('error',e=>{console.error(e.message);process.exitCode=1;});
 server.on('exit',code=>{process.exitCode=code||0;});
 process.on('SIGINT',()=>server.kill());process.on('SIGTERM',()=>server.kill());
}
main().catch(e=>{console.error('\n'+e.message);process.exitCode=1;});

