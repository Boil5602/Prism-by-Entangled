// Draws the website's weave (its own script, read from the website's source) frame by frame at 30 a second, and saves each picture.
import fs from "node:fs"; import http from "node:http"; import path from "node:path"; import { spawn } from "node:child_process";
const [src, out, secs] = [process.argv[2], process.argv[3], Number(process.argv[4] || 9)];
const astro = fs.readFileSync(src, "utf8");
const js = astro.slice(astro.indexOf("<script>") + 8, astro.lastIndexOf("</script>"));
const page = `<!doctype html><meta charset=utf-8><style>html,body{margin:0;background:#0D0D18}.weave{width:540px}canvas{display:block;width:540px;height:300px}button{position:absolute;left:-99px}</style>
<div class="weave" data-weave><canvas></canvas><button data-weave-toggle></button></div>
<script>var pend=null;window.requestAnimationFrame=function(f){pend=f;return 1};window.cancelAnimationFrame=function(){pend=null};</script>
<script>${js}</script>
<script>(async function(){
  var c=document.querySelector('canvas'), n=0, now=1000;
  async function save(){ var b=await new Promise(r=>c.toBlob(r,'image/png')); await fetch('/f/'+String(n++).padStart(4,'0'),{method:'POST',body:b}); }
  await new Promise(r=>setTimeout(r,300));
  for(var i=0;i<24;i++) await save();              // the still logo
  document.querySelector('button').click();
  for(var k=0;k<${Math.round(secs * 30)};k++){ now+=1000/30; var f=pend; pend=null; if(f) f(now); await save(); }
  await fetch('/done',{method:'POST'});
})();</script>`;
let chrome;
const srv = http.createServer((q, r) => {
  if (q.method === "GET") { r.setHeader("content-type", "text/html"); return r.end(page); }
  const bufs = []; q.on("data", (b) => bufs.push(b)); q.on("end", () => {
    if (q.url === "/done") { r.end(); console.log("frames:", fs.readdirSync(out).length); chrome.kill(); srv.close(); return; }
    fs.writeFileSync(path.join(out, q.url.slice(3) + ".png"), Buffer.concat(bufs)); r.end();
  });
}).listen(0, "127.0.0.1", () => {
  const exe = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => fs.existsSync(p));
  chrome = spawn(exe, ["--headless=new", "--mute-audio", "--force-device-scale-factor=2", "--window-size=540,400", "--user-data-dir=" + path.join(out, "..", "profile"),
    "--disable-background-timer-throttling", "http://127.0.0.1:" + srv.address().port + "/"], { stdio: "ignore" });
});
