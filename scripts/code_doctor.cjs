const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

// 颜色输出辅助
const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  gray: '\x1b[90m',
};

function logHeader(title) {
  console.log(`\n${colors.bold}${colors.cyan}====================================================${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}  ${title}${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}====================================================${colors.reset}`);
}

function logSection(title) {
  console.log(`\n${colors.bold}${colors.yellow}>>> ${title}${colors.reset}`);
}

const stats = {
  filesScanned: 0,
  totalLines: 0,
  hardcodedColors: [],
  inlineStylesInJS: [],
  deadOrUnusedTokens: [],
  undefinedTokensUsed: [],
  commentSmells: [],
  largeFiles: [],
  globalPollution: [],
  aclDiscrepancies: [],
};

// 1. 扫描 CSS 变量与 Token
function analyzeCSS() {
  logSection('1. CSS 变量 (Design Tokens) 与样式健康度检查');
  const cssPath = path.join(ROOT, 'src', 'styles.css');
  if (!fs.existsSync(cssPath)) {
    console.log(`${colors.red}未找到 src/styles.css${colors.reset}`);
    return;
  }

  const cssContent = fs.readFileSync(cssPath, 'utf8');
  const lines = cssContent.split('\n');

  // 提取 :root 定义的所有变量
  const definedTokens = new Set();
  const tokenDefRegex = /--([a-zA-Z0-9_-]+)\s*:/g;
  let match;
  while ((match = tokenDefRegex.exec(cssContent)) !== null) {
    definedTokens.add(match[1]);
  }

  // 提取所有使用的 var(--xxx)
  const usedTokens = new Map();
  const tokenUseRegex = /var\(\s*--([a-zA-Z0-9_-]+)\s*\)/g;
  while ((match = tokenUseRegex.exec(cssContent)) !== null) {
    const t = match[1];
    usedTokens.set(t, (usedTokens.get(t) || 0) + 1);
  }

  // 检查在业务前端源文件和 HTML 中使用的 var(--xxx)
  function collectSourceFiles(dir, exts) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (fullPath.endsWith(path.join('components', 'liquid-glass'))) continue;
        out.push(...collectSourceFiles(fullPath, exts));
      } else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) {
        out.push(fullPath);
      }
    }
    return out;
  }

  const jsFiles = [
    ...collectSourceFiles(path.join(ROOT, 'src'), ['.ts', '.tsx', '.js']),
    path.join(ROOT, 'src', 'index.html'),
  ];

  // Tailwind v4 @theme / liquid-glass 运行时自动读取的系统级 Token
  const runtimeTokens = new Set(['font-sans', 'font-mono', 'background', 'foreground', 'muted', 'muted-foreground', 'stage', 'glass-surface']);

  for (const f of jsFiles) {
    if (fs.existsSync(f)) {
      const c = fs.readFileSync(f, 'utf8');
      while ((match = tokenUseRegex.exec(c)) !== null) {
        const t = match[1];
        usedTokens.set(t, (usedTokens.get(t) || 0) + 1);
      }
    }
  }

  // 找出定义了但未使用的 token
  for (const token of definedTokens) {
    if (!usedTokens.has(token) && !runtimeTokens.has(token)) {
      stats.deadOrUnusedTokens.push(token);
    }
  }

  // 找出使用了但未在 :root 中定义的 token
  for (const [token, count] of usedTokens.entries()) {
    if (!definedTokens.has(token)) {
      stats.undefinedTokensUsed.push({ token, count });
    }
  }

  // 扫描 CSS 中硬编码的 Hex 和 RGB 颜色（排除 :root 内部定义）
  const rootEndIndex = cssContent.indexOf('/* ===== 全局重置与基础样式 ===== */');
  const bodyCSS = rootEndIndex !== -1 ? cssContent.slice(rootEndIndex) : cssContent;
  const hexColorRegex = /#([0-9a-fA-F]{3,8})\b/g;
  const rgbaRegex = /rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+/g;

  let hexCount = 0;
  while ((match = hexColorRegex.exec(bodyCSS)) !== null) {
    hexCount++;
  }
  let rgbCount = 0;
  while ((match = rgbaRegex.exec(bodyCSS)) !== null) {
    rgbCount++;
  }

  console.log(`- :root 中定义的 Token 数量: ${definedTokens.size}`);
  console.log(`- 实际被引用的 Token 数量: ${usedTokens.size}`);
  console.log(`- 未被任何地方使用的死 Token (${stats.deadOrUnusedTokens.length} 个): ${stats.deadOrUnusedTokens.join(', ') || '无'}`);
  console.log(`- 使用但未定义的 Token (${stats.undefinedTokensUsed.length} 个): ${stats.undefinedTokensUsed.map(t => t.token).join(', ') || '无'}`);
  console.log(`- CSS 中跳过 Token 直接硬编码的颜色次数: Hex 出现 ${hexCount} 次, RGB/A 出现 ${rgbCount} 次`);
  console.log(`- styles.css 总体积: ${lines.length} 行 (${(cssContent.length / 1024).toFixed(1)} KB)`);
}

// 2. 扫描前端业务模块架构与异味 (Code Smells)
function analyzeJS() {
  logSection('2. TypeScript / React 架构、单文件体量与内联样式硬编码检查');
  
  function getSourceFiles(dir) {
    const list = [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (fullPath.endsWith(path.join('components', 'liquid-glass'))) continue;
        list.push(...getSourceFiles(fullPath));
      } else if (entry.isFile() && /\.(ts|tsx|js)$/.test(entry.name)) {
        list.push({
          name: path.relative(ROOT, fullPath).replace(/\\/g, '/'),
          path: fullPath
        });
      }
    }
    return list;
  }

  const jsFiles = getSourceFiles(path.join(ROOT, 'src'));

  for (const { name, path: filePath } of jsFiles) {
    if (!fs.existsSync(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');

    if (lines.length > 500) {
      stats.largeFiles.push({ file: name, lines: lines.length });
    }

    // 扫描模板与 JSX 里的内联 style="..." 或 style={{...}}
    const inlineStyleRegex = /style\s*=\s*(?:["']([^"']+)["']|\{\{([^}]+)\}\})/g;
    let match;
    let fileInlineStyles = 0;
    while ((match = inlineStyleRegex.exec(content)) !== null) {
      fileInlineStyles++;
      stats.inlineStylesInJS.push({ file: name, snippet: (match[1] || match[2] || '').slice(0, 50) });
    }

    // 扫描 DOM 直设 element.style.xxx
    const domStyleRegex = /\.style\.([a-zA-Z]+)\s*=/g;
    let domStyleCount = 0;
    while ((match = domStyleRegex.exec(content)) !== null) {
      domStyleCount++;
    }

    // 扫描 window.xxx 全局污染挂载
    const windowAssignRegex = /window\.([a-zA-Z0-9_$]+)\s*=/g;
    const globals = [];
    while ((match = windowAssignRegex.exec(content)) !== null) {
      globals.push(match[1]);
    }

    console.log(`- [${name}] 行数: ${lines.length} 行`);
    console.log(`  * 模板字符串中内联 style="..." 次数: ${fileInlineStyles}`);
    console.log(`  * DOM 直接操作 element.style.* 次数: ${domStyleCount}`);
    console.log(`  * window.* 全局属性挂载: ${globals.join(', ') || '无'}`);
  }
}

// 3. 扫描注释质量与“口水话/打谜语/历史事故痕迹”
function analyzeComments() {
  logSection('3. 代码注释质量、口水话与历史痕迹扫描');
  const targetExts = ['.ts', '.tsx', '.js', '.rs', '.css', '.html'];
  
  function scanDir(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (['node_modules', 'dist', 'target', '.git'].includes(entry.name)) continue;
        if (fullPath.endsWith(path.join('components', 'liquid-glass'))) continue;
        scanDir(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name);
        if (targetExts.includes(ext)) {
          scanFileComments(fullPath);
        }
      }
    }
  }

  const sentimentKeywords = [
    '曾因', '彻底根治', '彻底杜绝', '彻底消除', '最纯正', '找补', 
    '修复之前', '血的教训', '此前', '踩坑', '事故', '极其'
  ];

  function scanFileComments(filePath) {
    const relPath = path.relative(ROOT, filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');

    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      const isComment = trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('<!--');
      if (isComment) {
        for (const kw of sentimentKeywords) {
          if (trimmed.includes(kw)) {
            stats.commentSmells.push({
              file: relPath,
              line: idx + 1,
              keyword: kw,
              text: trimmed.slice(0, 80)
            });
            break;
          }
        }
      }
    });
  }

  scanDir(path.join(ROOT, 'src'));
  scanDir(path.join(ROOT, 'src-tauri', 'src'));

  console.log(`- 发现带有历史事故叙述/情绪化口水词的注释: ${stats.commentSmells.length} 处`);
  if (stats.commentSmells.length > 0) {
    console.log(`  典型示例前 6 处:`);
    stats.commentSmells.slice(0, 6).forEach(s => {
      console.log(`  [${s.file}:${s.line}] (${s.keyword}) -> ${s.text}`);
    });
  }
}

// 4. 扫描 Rust 后端命令与 ACL / 局域网白名单一致性
function analyzeBackend() {
  logSection('4. Rust 后端命令、ACL 与局域网白名单健康度');
  const libRsPath = path.join(ROOT, 'src-tauri', 'src', 'lib.rs');
  const serverRsPath = path.join(ROOT, 'src-tauri', 'src', 'server.rs');
  const permissionsTomlPath = path.join(ROOT, 'src-tauri', 'permissions', 'default.toml');

  if (!fs.existsSync(libRsPath) || !fs.existsSync(serverRsPath)) {
    console.log(`${colors.red}Rust 核心文件缺失${colors.reset}`);
    return;
  }

  const libContent = fs.readFileSync(libRsPath, 'utf8');
  const serverContent = fs.readFileSync(serverRsPath, 'utf8');

  // 提取 generate_handler 中注册的所有命令
  const handlerMatch = libContent.match(/invoke_handler\s*\(\s*tauri::generate_handler!\[([\s\S]*?)\]\s*\)/);
  const registeredCommands = handlerMatch 
    ? handlerMatch[1]
        .split('\n')
        .map(line => line.replace(/\/\/.*$/, '').trim())
        .join(' ')
        .split(',')
        .map(s => s.trim().replace(/^[a-zA-Z0-9_]+::/, ''))
        .filter(Boolean)
    : [];

  // 提取 server.rs 中的局域网允许命令
  const lanMatch = serverContent.match(/const LAN_ALLOWED_COMMANDS:\s*&\[&str\]\s*=\s*&\[([\s\S]*?)\];/);
  const lanCommands = lanMatch
    ? lanMatch[1].split(',').map(s => s.trim().replace(/"/g, '')).filter(Boolean)
    : [];

  // 提取 default.toml 中的 permissions
  let tomlCommands = [];
  if (fs.existsSync(permissionsTomlPath)) {
    const tomlContent = fs.readFileSync(permissionsTomlPath, 'utf8');
    const tomlMatch = tomlContent.match(/allow\s*=\s*\[([\s\S]*?)\]/);
    if (tomlMatch) {
      tomlCommands = tomlMatch[1].split(',').map(s => s.trim().replace(/"/g, '')).filter(Boolean);
    }
  }

  console.log(`- generate_handler 注册命令总数: ${registeredCommands.length}`);
  console.log(`- permissions/default.toml 允许命令总数: ${tomlCommands.length}`);
  console.log(`- 局域网 LAN_ALLOWED_COMMANDS 暴露命令总数: ${lanCommands.length}`);

  // 检查在 generate_handler 注册但未在 default.toml 中的命令
  const missingInAcl = registeredCommands.filter(c => !tomlCommands.includes(c));
  if (missingInAcl.length > 0) {
    console.log(`  ${colors.red}* 警告：在 generate_handler 注册但未在 default.toml 放行的命令: ${missingInAcl.join(', ')}${colors.reset}`);
  } else {
    console.log(`  ${colors.green}* IPC generate_handler 与 default.toml 权限配置 100% 同步${colors.reset}`);
  }

  // 检查局域网白名单命令是否都在后端存在
  const invalidLan = lanCommands.filter(c => !registeredCommands.includes(c));
  if (invalidLan.length > 0) {
    console.log(`  ${colors.yellow}* 局域网白名单中存在但在桌面 IPC 未注册的命令: ${invalidLan.join(', ')}${colors.reset}`);
  }
}

// 5. 综合总结与体检结论
function runDoctor() {
  logHeader('WebBox 自动化全栈代码体检报告 (Code Doctor)');
  analyzeCSS();
  analyzeJS();
  analyzeComments();
  analyzeBackend();

  logSection('5. Doctor 综合体检结果概要');
  console.log(`- 超大单文件数量 (>500行): ${stats.largeFiles.length} 个 (${stats.largeFiles.map(f => `${f.file}:${f.lines}行`).join(', ')})`);
  console.log(`- JS 内联 HTML style 违规数: ${stats.inlineStylesInJS.length} 处`);
  console.log(`- 未使用的 CSS Token: ${stats.deadOrUnusedTokens.length} 个`);
  console.log(`- 情绪化/事故复盘口水注释: ${stats.commentSmells.length} 处`);
  console.log(`\n${colors.bold}${colors.green}自动化检查完成。即将进入人工深度白盒审计阶段...${colors.reset}\n`);
}

runDoctor();
