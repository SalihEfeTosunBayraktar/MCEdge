import { loadProject } from "../../../src/ir/storage.ts";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const d = process.argv[2];
for (let i=0;i<4;i++){ const t=performance.now(); const p=loadProject(d); console.log("load", (performance.now()-t).toFixed(0)); if(i==3){
 const t2=performance.now(); let n=0; const root=join(d,"elements"); for(const f of readdirSync(root)){ for(const e of readdirSync(join(root,f))){ statSync(join(root,f,e)); n++; } } console.log("readdir+stat",n,(performance.now()-t2).toFixed(0));
 const t3=performance.now(); structuredClone(p); console.log("clone",(performance.now()-t3).toFixed(0)); } }
