const fs = require('fs');
const path = require('path');

const root = 'D:/Temp/Demo/WebAppBox';
const cssFiles = [];
const jsFiles = [];
const htmlFiles = [];

function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (['node_modules', 'src-tauri', 'target', '.git', 'dist'].includes(ent.name)) continue;
      walk(p);
    } else if (ent.name.endsWith('.css')) cssFiles.push(p);
    else if (ent.name.endsWith('.js')) jsFiles.push(p);
    else if (ent.name.endsWith('.html')) htmlFiles.push(p);
  }
}
walk(root);

// Collect defined variables
const defined = new Set();
function collectDefs(text) {
  const re = /(--[a-zA-Z0-9_-]+)\s*:/g;
  let m;
  while ((m = re.exec(text)) !== null) defined.add(m[1]);
}

// Collect used variables
const used = new Map(); // name -> [locations]
function collectUsed(text, file) {
  const re = /var\(\s*(--[a-zA-Z0-9_-]+)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const name = m[1];
    if (!used.has(name)) used.set(name, []);
    used.get(name).push(path.basename(file) + ':' + (text.slice(0, m.index).split('\n').length));
  }
}

// inline style attributes in HTML can define vars too; read them
for (const f of cssFiles) { collectDefs(fs.readFileSync(f, 'utf8')); collectUsed(fs.readFileSync(f, 'utf8'), f); }
for (const f of jsFiles) { const t = fs.readFileSync(f, 'utf8'); collectDefs(t); collectUsed(t, f); }
for (const f of htmlFiles) { const t = fs.readFileSync(f, 'utf8'); collectDefs(t); collectUsed(t, f); }

// Also scan imported app pages under APPDATA for var() usages referencing our tokens (optional)
// Report undefined
const undefined = [];
for (const [name, locs] of used.entries()) {
  if (!defined.has(name)) undefined.push({ name, locs });
}
undefined.sort((a, b) => a.name.localeCompare(b.name));

console.log('=== 已定义的变量数:', defined.size);
console.log('=== 引用但未定义的变量 (' + undefined.length + ' 个) ===');
for (const u of undefined) {
  console.log(`\n${u.name}  (出现 ${u.locs.length} 处)`);
  console.log('  示例位置: ' + u.locs.slice(0, 5).join(', '));
}
