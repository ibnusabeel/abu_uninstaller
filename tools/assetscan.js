const fs=require("fs"),zlib=require("zlib"),path=require("path");
const base="C:\\Users\\ibnus\\code\\uninstaller\\target\\release\\build";
const dirs=fs.readdirSync(base).filter(d=>d.startsWith("abu"));
const out=[];
for(const d of dirs){
  const p=path.join(base,d,"out","tauri-codegen-assets");
  if(!fs.existsSync(p))continue;
  for(const f of fs.readdirSync(p)){
    const full=path.join(p,f);const buf=fs.readFileSync(full);
    let dec=null,how="";
    try{dec=zlib.brotliDecompressSync(buf);how="brotli";}catch(e){try{dec=zlib.gunzipSync(buf);how="gzip";}catch(e2){dec=buf;how="raw";}}
    const t=dec.toString("utf8");
    out.push({dir:d,f:f.slice(0,10),size:buf.length,dec:dec.length,how,installPage:t.indexOf("ABU SETUP")>=0,mainPage:t.indexOf("EXECUTE REMOVAL")>=0||t.indexOf("SCAN TRACES")>=0});
  }
}
console.log(JSON.stringify(out,null,1));