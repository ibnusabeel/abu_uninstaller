
const fs = require('fs'), path = require('path');
const OUT = 'C:/Users/ibnus/code/uninstaller/web/vendor/fonts';
const CSS = 'C:/Users/ibnus/code/uninstaller/web/css/fonts.css';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FAMILIES = [
  { name: 'Prompt', weights: [400, 500, 600, 700, 800], slug: 'prompt' },
  { name: 'Chakra Petch', weights: [400, 500, 600, 700], slug: 'chakra' }
];
function q(f) { return 'family=' + f.name.replace(/ /g, '+') + ':wght@' + f.weights.join(';'); }
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  let outCss = '/* Local font faces - Prompt (headings) + Chakra Petch (body). Vendored, no network needed. */\n';
  const manifest = [];
  for (const fam of FAMILIES) {
    const url = 'https://fonts.googleapis.com/css2?' + q(fam) + '&display=swap';
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error('css ' + fam.name + ' ' + res.status);
    const css = await res.text();
    const blocks = css.split('@font-face').slice(1);
    for (const raw of blocks) {
      const head = raw.split('}')[0];
      const subsetM = raw.match(/\/\*\s*([a-z-]+)\s*\*\//);
      const subset = subsetM ? subsetM[1] : 'latin';
      const weight = (head.match(/font-weight:\s*(\d+)/) || [])[1];
      const srcM = head.match(/src:\s*url\((https:[^)]+)\)/);
      const rangeM = head.match(/unicode-range:\s*([^;]+);/);
      if (!srcM || !weight) continue;
      const file = fam.slug + '-' + subset + '-' + weight + '.woff2';
      const dst = path.join(OUT, file);
      if (!fs.existsSync(dst)) {
        const r2 = await fetch(srcM[1], { headers: { 'User-Agent': UA } });
        if (!r2.ok) throw new Error('font ' + file + ' ' + r2.status);
        const buf = Buffer.from(await r2.arrayBuffer());
        fs.writeFileSync(dst, buf);
        manifest.push([file, buf.length]);
      } else { manifest.push([file + ' (cached)', fs.statSync(dst).size]); }
      outCss += '\n@font-face {\n  font-family: \'' + fam.name + '\';\n  font-style: normal;\n  font-weight: ' + weight + ';\n  font-display: swap;\n  src: url(\'../vendor/fonts/' + file + '\') format(\'woff2\');\n' + (rangeM ? '  unicode-range: ' + rangeM[1].trim() + ';\n' : '') + '}\n';
    }
  }
  fs.writeFileSync(CSS, outCss);
  console.log(manifest.map(m => m.join('  ')).join('\n'));
  console.log('css bytes ' + outCss.length);
}
main().catch(e => { console.log('FAIL ' + e.message); process.exitCode = 1; });
