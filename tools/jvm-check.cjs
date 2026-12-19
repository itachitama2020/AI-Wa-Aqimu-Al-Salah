"use strict";
// Uses the Kotlin compiler bundled with this project's Gradle distribution.
const {execFileSync:run}=require("node:child_process");
const fs=require("node:fs"), path=require("node:path"),os=require("node:os");
process.chdir(path.join(__dirname,".."));
const home=process.env.GRADLE_HOME || ".toolchain/gradle-8.13";
const lib=path.join(home,"lib");
const jdk=process.env.JAVA_HOME || ".toolchain/jdk-21.0.11+10";
const java=fs.existsSync(jdk)?path.join(jdk,"bin","java"):"java";
const cp=fs.readdirSync(lib).filter(f=>/^(kotlin-stdlib-|kotlinx-coroutines-core-jvm-)\d.*\.jar$/.test(f)).map(f=>path.join(lib,f)).join(path.delimiter);
const suites=["PanelActionsTest","ScheduleTest","SilenceTest","DownloadTest","RecordingArchiveTest","PageStoreTest","RecitationCacheTest","RecitationQueueTest","EditionStoreTest"];
const source=["PanelOwner","ApkShare","SchedulePolicy","SilenceDetector","RecognitionClock","ScanFiles","UpdateDownload","RecordingArchive","PageStore","RecitationCache","RecitationIndex","RecitationClip","EditionStore"].map(n=>"app/src/main/java/org/aqimu/tilawa/"+n+".kt");
source.push("app/src/main/java/org/aqimu/tilawa/RecitationQueue.kt");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"wartil-tests-"));
const options={stdio:"inherit",timeout:120000};
try{
  run(java,["-cp",path.join(lib,"*"),"org.jetbrains.kotlin.cli.jvm.K2JVMCompiler","-no-stdlib","-no-reflect","-classpath",cp,"-d",tmp,...source,...suites.map(s=>"tools/"+s+".kt")],options);
  for(const suite of suites){
    run(java,["-cp",tmp+path.delimiter+cp,"org.aqimu.tilawa."+suite+"Kt"],options);
    console.log("PASS",suite);
  }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
