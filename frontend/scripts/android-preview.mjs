import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const adb=process.env.ADB_PATH||'adb';
function run(command,args,options={}) {
 const result=spawnSync(command,args,{encoding:'utf8',...options});
 if(result.error) throw new Error(`${command} unavailable. Install Android Platform Tools or set ADB_PATH.`);
 if(result.status!==0) throw new Error(result.stderr.trim()||`${command} failed.`);
 return result.stdout;
}
try {
 const output=run(adb,['devices']);
 const rows=output.trim().split('\n').slice(1).filter(Boolean);
 if(rows.some(row=>row.includes('no permissions'))) throw new Error('Linux USB permissions missing. Install android-sdk-platform-tools-common, reload udev rules and reconnect the phone. See docs/ANDROID_USB_TESTING.md.');
 const devices=rows.filter(row=>/\sdevice$/.test(row.trim()));
 if(devices.length!==1) throw new Error('Connect exactly one phone, enable USB debugging and accept the computer authorization prompt.');
 const serial=devices[0].split(/\s/)[0];
 const build=spawnSync('npm',['run','build'],{cwd,stdio:'inherit',env:{...process.env,VITE_API_URL:'',VITE_SOCKET_URL:''}});
 if(build.status!==0) process.exit(build.status||1);
 run(adb,['-s',serial,'reverse','tcp:4173','tcp:4173']);
 console.log('USB preview: http://localhost:4173/?view=map — start the backend separately on port 5000. SMS/voice/push flags stay disabled.');
 const preview=spawn('npm',['run','preview','--','--host','127.0.0.1','--port','4173','--strictPort'],{cwd,stdio:'inherit'});
 if(process.argv.includes('--open')) {
  const ready=async()=>{for(let attempt=0;attempt<40;attempt++) {try { const response=await fetch('http://127.0.0.1:4173/');if(response.ok){run(adb,['-s',serial,'shell','am','start','-a','android.intent.action.VIEW','-d','http://localhost:4173/?view=map']);return;}}catch{}await new Promise(resolve=>setTimeout(resolve,250));}console.error('Preview did not become ready. Open the URL manually when ready.');};
  await ready();
 }
 preview.on('exit',code=>process.exit(code||0));
 process.on('SIGINT',()=>preview.kill('SIGINT'));
 process.on('SIGTERM',()=>preview.kill('SIGTERM'));
} catch(error) { console.error(error.message);process.exitCode=1; }
