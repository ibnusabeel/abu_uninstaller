
const fs = require('fs'), path = require('path');
const DIR = 'C:/Users/ibnus/code/uninstaller/web/vendor/fonts';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FAM = [{ n: 'Prompt', s: 'prompt', w: [400, 500, 600, 700, 800] }, { n: 'Chakra Petch', s: 'chakra', w: [400, 500, 600, 700] }];
const KEEP = ['thai', 'latin', 'latin-ext'];
(async () => {
  let added = 0;
  for (const f of FAM) {
    const url = 'https://fonts.googleapis.com/css2?family=' + f.n.replace(/ /g, '+') + ':wght@' + f.w.join(';') + '&display=swap';
    const css = await (await fetch(url, { headers: { 'User-Agent': UA } })).text();
    const re = /\/\*\s*([a-z-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g;
    let m;
    while ((m = re.exec(css))) {
      const subset = m[1], body = m[2];
      const w = (body.match(/font-weight:\s*(\d+)/) || [])[1];
      const src = (body.match(/url\((https:[^)]+)\)/) || [])[1];
      if (!w || !src || !KEEP.includes(subset)) continue;
      const file = path.join(DIR, f.s + '-' + subset + '-' + w + '.woff2');
      if (fs.existsSync(file)) continue;
      const buf = Buffer.from(await (await fetch(src, { headers: { 'User-Agent': UA } })).arrayBuffer());
      fs.writeFileSync(file, buf);
      console.log('+' + path.basename(file) + ' ' + buf.length);
      added++;
    }
  }
  console.log('added ' + added);
})().catch(e => { console.log('FAIL ' + e.message); process.exitCode = 1; });
