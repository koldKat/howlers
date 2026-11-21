const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'howlers-backup-'));
const config={APP_ROOT:root,BACKUP_DIR:root,BACKUP_RETENTION_MS:30*86400000,BACKUPS_DISABLED:false};
const context={module:{exports:{}},console:{log(){}},Date,setTimeout,require(name){
 if(name==='./config')return config;
 if(name==='./db')return {createBackup(file){fs.writeFileSync(file,'snapshot');}};
 if(name==='child_process')return {execFileSync(_command,args){fs.writeFileSync(args[1],'PK snapshot');}};
 return require(name);
}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../server/backup.js'),'utf8'),context);
const backup=context.module.exports;
test.after(()=>fs.rmSync(root,{recursive:true,force:true}));
test('daily backups keep one ZIP per date and remove temporary snapshots',()=>{
 assert.equal(backup.formatBackupStamp(new Date(2026,10,21,3)),backup.formatBackupStamp(new Date(2026,10,21,23)));
 backup.runDatabaseBackup();backup.runDatabaseBackup();
 assert.equal(fs.readdirSync(root).filter(name=>name.endsWith('.zip')).length,1);
 assert.equal(fs.readdirSync(root).some(name=>name.endsWith('.sqlite')),false);
});
test('30-day retention preserves recent archives and unrelated files',()=>{
 const now=Date.now();
 for(const [name,days] of [['database-2026-11-01.zip',20],['database-2026-10-01_03-00-00.zip',40],['backup.test.js',40]]){
  const file=path.join(root,name);fs.writeFileSync(file,'test');const date=new Date(now-days*86400000);fs.utimesSync(file,date,date);
 }
 assert.equal(backup.pruneOldBackups(now),1);
 assert.ok(fs.existsSync(path.join(root,'database-2026-11-01.zip')));
 assert.ok(fs.existsSync(path.join(root,'backup.test.js')));
});
