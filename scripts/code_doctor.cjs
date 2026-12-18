const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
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
  hardcodedColors: [],
  inlineStylesInJS: [],
  domDirectStyles: [],
  deadOrUnusedTokens: [],
  undefinedTokensUsed: [],
  commentSmells: [],
  largeFiles: [],
  aclDiscrepancies: [],
  ipcDiscrepancies: [],
};

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Extract top-level CSS rule blocks matching exact `:root`, `[data-theme='dark']`,
 * `[data-theme="dark"]`, or `@theme` selectors so descendant rules inside those
 * selectors cannot hide hardcoded colors.
 */
function partitionThemeBlocks(css) {
  const exactTokenSelectors = new Set([':root', "[data-theme='dark']", '[data-theme="dark"]', '@theme']);
  const tokenBlocks = [];
  let outsideCss = '';
  let i = 0;

  while (i < css.length) {
    const braceIdx = css.indexOf('{', i);
    if (braceIdx === -1) {
      outsideCss += css.slice(i);
      break;
    }

    const rawHeader = css.slice(i, braceIdx);
    const semiIdx = rawHeader.lastIndexOf(';');
    const header = (semiIdx !== -1 ? rawHeader.slice(semiIdx + 1) : rawHeader).trim();
    let depth = 1;
    let j = braceIdx + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }

    const fullBlock = css.slice(i, j);
    const body = css.slice(braceIdx + 1, j - 1);
    const selectors = header.split(',').map((s) => s.trim()).filter(Boolean);
    const isTokenBlock =
      selectors.length > 0 && selectors.every((sel) => exactTokenSelectors.has(sel));
    if (isTokenBlock) {
      tokenBlocks.push(body);
    } else {
      outsideCss += fullBlock;
    }
    i = j;
  }

  return { tokenBlocks, outsideCss };
}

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

// 1. 扫描 CSS 变量与 Token
function analyzeCSS() {
  logSection('1. CSS 变量 (Design Tokens) 与样式健康度检查');
  const cssPath = path.join(ROOT, 'src', 'styles.css');
  if (!fs.existsSync(cssPath)) {
    console.log(`${colors.red}未找到 src/styles.css${colors.reset}`);
    stats.undefinedTokensUsed.push({ token: 'MISSING_STYLES_CSS', count: 1 });
    return;
  }

  const rawCss = fs.readFileSync(cssPath, 'utf8');
  const cssContent = stripCssComments(rawCss);
  const { tokenBlocks, outsideCss } = partitionThemeBlocks(cssContent);

  const definedTokens = new Set();
  const tokenDefRegex = /--([a-zA-Z0-9_-]+)\s*:/g;
  for (const block of tokenBlocks) {
    let match;
    while ((match = tokenDefRegex.exec(block)) !== null) {
      definedTokens.add(match[1]);
    }
  }

  // 允许通过 JS .style.setProperty('--...', ...) 动态写入的运行时坐标变量
  const runtimeDynamicVars = new Set(['drag-x', 'drag-y', 'drag-w', 'drag-h', 'ctx-x', 'ctx-y']);

  const usedTokens = new Map();
  const tokenUseRegex = /var\(\s*--([a-zA-Z0-9_-]+)(?:\s*,[^)]*)?\)/g;
  let match;
  while ((match = tokenUseRegex.exec(cssContent)) !== null) {
    const t = match[1];
    usedTokens.set(t, (usedTokens.get(t) || 0) + 1);
  }

  const sourceFiles = [
    ...collectSourceFiles(path.join(ROOT, 'src'), ['.ts', '.tsx', '.js']),
    path.join(ROOT, 'src', 'index.html'),
  ];

  // Tailwind v4 @theme / liquid-glass 运行时自动读取的系统级 Token
  const runtimeTokens = new Set([
    'font-sans',
    'font-mono',
    'background',
    'foreground',
    'muted',
    'muted-foreground',
    'stage',
    'glass-surface',
    ...runtimeDynamicVars,
  ]);

  for (const f of sourceFiles) {
    if (!fs.existsSync(f)) continue;
    const c = fs.readFileSync(f, 'utf8');
    while ((match = tokenUseRegex.exec(c)) !== null) {
      const t = match[1];
      usedTokens.set(t, (usedTokens.get(t) || 0) + 1);
    }
  }

  for (const token of definedTokens) {
    if (!usedTokens.has(token) && !runtimeTokens.has(token)) {
      stats.deadOrUnusedTokens.push(token);
    }
  }

  for (const [token, count] of usedTokens.entries()) {
    if (!definedTokens.has(token) && !runtimeDynamicVars.has(token)) {
      stats.undefinedTokensUsed.push({ token, count });
    }
  }

  const hexColorRegex = /#([0-9a-fA-F]{3,8})\b/g;
  const colorFnRegex = /\b(?:rgba?|hsla?|oklch|oklab)\s*\(/gi;

  while ((match = hexColorRegex.exec(outsideCss)) !== null) {
    stats.hardcodedColors.push(`styles.css:${match[0]}`);
  }
  while ((match = colorFnRegex.exec(outsideCss)) !== null) {
    stats.hardcodedColors.push(`styles.css:${match[0].trim()}`);
  }

  console.log(`- 主题块定义 Token 数量: ${definedTokens.size}`);
  console.log(`- 实际引用 Token 数量: ${usedTokens.size}`);
  console.log(`- 死 Token (${stats.deadOrUnusedTokens.length} 个): ${stats.deadOrUnusedTokens.join(', ') || '无'}`);
  console.log(`- 未定义 Token (${stats.undefinedTokensUsed.length} 个): ${stats.undefinedTokensUsed.map((t) => t.token).join(', ') || '无'}`);
  console.log(`- CSS 主题块外裸写颜色次数: ${stats.hardcodedColors.length}`);
  console.log(`- styles.css 总体积: ${rawCss.split('\n').length} 行 (${(rawCss.length / 1024).toFixed(1)} KB)`);
}

function findJsxInlineStyles(content) {
  const hits = [];
  const len = content.length;
  for (let i = 0; i < len; i++) {
    if (content[i] !== '<') continue;
    const next = content[i + 1];
    if (!next || !/[a-zA-Z]/.test(next)) continue;
    // Skip TypeScript generic annotations like Foo<Bar> or Array<Record<...>>
    const prev = i > 0 ? content[i - 1] : '';
    if (/[a-zA-Z0-9_$)]/.test(prev)) continue;

    let j = i + 1;
    let braceDepth = 0;
    let quote = null;
    while (j < len) {
      const ch = content[j];
      if (quote) {
        if (ch === '\\') {
          j += 2;
          continue;
        }
        if (ch === quote) quote = null;
        j++;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
        j++;
        continue;
      }
      if (ch === '{') {
        braceDepth++;
        j++;
        continue;
      }
      if (ch === '}') {
        if (braceDepth > 0) braceDepth--;
        j++;
        continue;
      }
      if (ch === '>' && braceDepth === 0) {
        break;
      }
      if (braceDepth === 0 && /^\sstyle\s*=\s*(?:"|'|\{)/.test(content.slice(j, j + 16))) {
        hits.push(content.slice(i, Math.min(len, j + 28)).replace(/\s+/g, ' '));
        break;
      }
      j++;
    }
    i = j;
  }
  return hits;
}

// 2. 扫描前端业务模块架构与异味
function analyzeJS() {
  logSection('2. TypeScript / React 架构、单文件体量与内联样式检查');

  const jsFiles = collectSourceFiles(path.join(ROOT, 'src'), ['.ts', '.tsx', '.js']).map((fullPath) => ({
    name: path.relative(ROOT, fullPath).replace(/\\/g, '/'),
    path: fullPath,
  }));

  const htmlPath = path.join(ROOT, 'src', 'index.html');
  if (fs.existsSync(htmlPath)) {
    jsFiles.push({ name: 'src/index.html', path: htmlPath });
  }

  for (const { name, path: filePath } of jsFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');

    if (lines.length > 500 && !name.endsWith('.css')) {
      stats.largeFiles.push({ file: name, lines: lines.length });
    }

    const jsxHits = findJsxInlineStyles(content);
    let fileInlineStyles = jsxHits.length;
    for (const snippet of jsxHits) {
      stats.inlineStylesInJS.push({ file: name, snippet });
    }

    // 检查模板字符串中拼接 style="..."
    const tplStyleRegex = /\sstyle\s*=\s*["']([^"']+)["']/g;
    let match;
    while ((match = tplStyleRegex.exec(content)) !== null) {
      fileInlineStyles++;
      stats.inlineStylesInJS.push({ file: name, snippet: match[0].slice(0, 60) });
    }

    const domStylePropRegex = /\.style\.([a-zA-Z]+)\s*=/g;
    let domStyleCount = 0;
    while ((match = domStylePropRegex.exec(content)) !== null) {
      domStyleCount++;
      stats.domDirectStyles.push({ file: name, prop: match[1] });
    }

    const setPropRegex = /\.style\.setProperty\(\s*['"]([^'"]+)['"]/g;
    while ((match = setPropRegex.exec(content)) !== null) {
      if (!match[1].startsWith('--')) {
        domStyleCount++;
        stats.domDirectStyles.push({ file: name, prop: match[1] });
      }
    }

    const windowAssignRegex = /window\.([a-zA-Z0-9_$]+)\s*=/g;
    const globals = [];
    while ((match = windowAssignRegex.exec(content)) !== null) {
      globals.push(match[1]);
    }

    if (fileInlineStyles > 0 || domStyleCount > 0 || globals.length > 0 || lines.length > 500) {
      console.log(`- [${name}] 行数: ${lines.length}, style: ${fileInlineStyles}, .style.*: ${domStyleCount}, window.*: ${globals.join(', ') || '无'}`);
    }
  }
}

// 3. 扫描注释质量
function analyzeComments() {
  logSection('3. 代码注释质量与历史痕迹扫描');
  const targetExts = ['.ts', '.tsx', '.js', '.rs', '.css', '.html'];

  function scanDir(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (['node_modules', 'dist', 'target', '.git'].includes(entry.name)) continue;
        if (fullPath.endsWith(path.join('components', 'liquid-glass'))) continue;
        scanDir(fullPath);
      } else if (entry.isFile() && targetExts.includes(path.extname(entry.name))) {
        scanFileComments(fullPath);
      }
    }
  }

  const sentimentKeywords = [
    '曾因', '彻底根治', '彻底杜绝', '彻底消除', '最纯正', '找补',
    '修复之前', '血的教训', '此前', '踩坑', '事故', '极其',
  ];

  function extractLineComment(line) {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('<!--')) {
      return trimmed;
    }
    const strippedUrls = line.replace(/(?:https?|webbox):\/\/\S+/g, '');
    const slashIdx = strippedUrls.indexOf('//');
    return slashIdx !== -1 ? strippedUrls.slice(slashIdx) : '';
  }

  function scanFileComments(filePath) {
    const relPath = path.relative(ROOT, filePath).replace(/\\/g, '/');
    const lines = fs.readFileSync(filePath, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      const comment = extractLineComment(line);
      if (!comment) return;
      for (const kw of sentimentKeywords) {
        if (comment.includes(kw)) {
          stats.commentSmells.push({ file: relPath, line: idx + 1, keyword: kw, text: comment.slice(0, 80) });
          break;
        }
      }
    });
  }

  scanDir(path.join(ROOT, 'src'));
  scanDir(path.join(ROOT, 'src-tauri', 'src'));
  console.log(`- 情绪化/历史叙事注释: ${stats.commentSmells.length} 处`);
}

function parseQuotedList(body, commentPrefix) {
  const cleaned = body
    .split('\n')
    .map((line) => line.replace(new RegExp(`${commentPrefix}.*$`), '').trim())
    .join(' ');
  const items = [];
  const strRegex = /"([^"]+)"/g;
  let m;
  while ((m = strRegex.exec(cleaned)) !== null) {
    items.push(m[1]);
  }
  return items;
}

const ADMIN_ONLY_COMMANDS = new Set([
  'add_app',
  'remove_app',
  'update_app',
  'reorder_apps',
  'start_app',
  'stop_app',
  'set_app_lan_share',
  'pick_folder',
  'export_app',
  'backup_app',
  'clear_app_cache',
  'clear_app_backup',
  'update_global_config',
  'restore_backup',
  'create_desktop_shortcut',
  'install_plugin_from_zip',
  'open_plugins_folder',
  'open_logs_folder',
  'open_config_folder',
  'update_log_settings',
  'clear_logs',
]);

// 4. 扫描 Rust 后端命令、ACL、局域网白名单与前端 ipc.ts 一致性
function analyzeBackendAndIpc() {
  logSection('4. Rust 后端命令、ACL、局域网白名单与前端 IPC 一致性');
  const libRsPath = path.join(ROOT, 'src-tauri', 'src', 'lib.rs');
  const serverRsPath = path.join(ROOT, 'src-tauri', 'src', 'server.rs');
  const permissionsTomlPath = path.join(ROOT, 'src-tauri', 'permissions', 'default.toml');
  const ipcTsPath = path.join(ROOT, 'src', 'ipc.ts');

  if (!fs.existsSync(libRsPath) || !fs.existsSync(serverRsPath) || !fs.existsSync(permissionsTomlPath)) {
    stats.aclDiscrepancies.push('Rust 核心文件或 permissions/default.toml 缺失');
    return;
  }

  const libContent = fs.readFileSync(libRsPath, 'utf8');
  const serverContent = fs.readFileSync(serverRsPath, 'utf8');
  const tomlContent = fs.readFileSync(permissionsTomlPath, 'utf8');

  const handlerMatch = libContent.match(/invoke_handler\s*\(\s*tauri::generate_handler!\[([\s\S]*?)\]\s*\)/);
  const registeredCommands = handlerMatch
    ? handlerMatch[1]
        .split('\n')
        .map((line) => line.replace(/\/\/.*$/, '').trim())
        .join(' ')
        .split(',')
        .map((s) => s.trim().replace(/^[a-zA-Z0-9_]+::/, ''))
        .filter(Boolean)
    : [];

  const lanMatch = serverContent.match(/const LAN_ALLOWED_COMMANDS:\s*&\[&str\]\s*=\s*&\[([\s\S]*?)\];/);
  const lanCommands = lanMatch ? parseQuotedList(lanMatch[1], '\\/\\/') : [];

  const allPermMatch = tomlContent.match(
    /identifier\s*=\s*"allow-all-commands"[\s\S]*?commands\.allow\s*=\s*\[([\s\S]*?)\]/,
  );
  const tomlAllCommands = allPermMatch ? parseQuotedList(allPermMatch[1], '#') : [];

  const appWinPermMatch = tomlContent.match(
    /identifier\s*=\s*"allow-app-window-commands"[\s\S]*?commands\.allow\s*=\s*\[([\s\S]*?)\]/,
  );
  const tomlAppWinCommands = appWinPermMatch ? parseQuotedList(appWinPermMatch[1], '#') : [];

  console.log(`- generate_handler 注册命令总数: ${registeredCommands.length}`);
  console.log(`- allow-all-commands 数量: ${tomlAllCommands.length}`);
  console.log(`- allow-app-window-commands 数量: ${tomlAppWinCommands.length}`);
  console.log(`- LAN_ALLOWED_COMMANDS 数量: ${lanCommands.length}`);

  const missingInAcl = registeredCommands.filter((c) => !tomlAllCommands.includes(c));
  const extraInAcl = tomlAllCommands.filter((c) => !registeredCommands.includes(c));
  const invalidAppWin = tomlAppWinCommands.filter((c) => !registeredCommands.includes(c));
  const invalidLan = lanCommands.filter((c) => !registeredCommands.includes(c));
  const forbiddenInAppWin = tomlAppWinCommands.filter((c) => ADMIN_ONLY_COMMANDS.has(c));
  const forbiddenInLan = lanCommands.filter((c) => ADMIN_ONLY_COMMANDS.has(c));

  if (missingInAcl.length) stats.aclDiscrepancies.push(`generate_handler 未同步到 allow-all-commands: ${missingInAcl.join(', ')}`);
  if (extraInAcl.length) stats.aclDiscrepancies.push(`allow-all-commands 存在冗余无效命令: ${extraInAcl.join(', ')}`);
  if (invalidAppWin.length) stats.aclDiscrepancies.push(`allow-app-window-commands 存在无效命令: ${invalidAppWin.join(', ')}`);
  if (invalidLan.length) stats.aclDiscrepancies.push(`LAN_ALLOWED_COMMANDS 存在未注册命令: ${invalidLan.join(', ')}`);
  if (forbiddenInAppWin.length) stats.aclDiscrepancies.push(`allow-app-window-commands 越权包含管理命令: ${forbiddenInAppWin.join(', ')}`);
  if (forbiddenInLan.length) stats.aclDiscrepancies.push(`LAN_ALLOWED_COMMANDS 越权包含管理命令: ${forbiddenInLan.join(', ')}`);

  if (fs.existsSync(ipcTsPath)) {
    const ipcContent = fs.readFileSync(ipcTsPath, 'utf8');
    const ipcCmdRegex = /\bcall(?:<[^()]+>)?\(\s*'([^']+)'/g;
    const ipcCmds = [];
    let m;
    while ((m = ipcCmdRegex.exec(ipcContent)) !== null) {
      ipcCmds.push(m[1]);
    }
    const missingFromRust = ipcCmds.filter((c) => !registeredCommands.includes(c));
    if (missingFromRust.length) {
      stats.ipcDiscrepancies.push(`src/ipc.ts 调用了后端未注册命令: ${missingFromRust.join(', ')}`);
    }
    console.log(`- src/ipc.ts 声明 IPC 命令总数: ${ipcCmds.length}`);
  }
}

function runDoctor() {
  logHeader('WebBox 自动化全栈代码体检报告 (Code Doctor)');
  analyzeCSS();
  analyzeJS();
  analyzeComments();
  analyzeBackendAndIpc();

  logSection('5. Doctor 门禁汇总');
  const checks = [
    ['超大单文件 (>500行)', stats.largeFiles.map((f) => `${f.file}:${f.lines}`)],
    ['JSX/HTML 内联 style', stats.inlineStylesInJS.map((s) => `${s.file}: ${s.snippet}`)],
    ['DOM 直接写 .style.*', stats.domDirectStyles.map((s) => `${s.file}.${s.prop}`)],
    ['主题块外裸写颜色', stats.hardcodedColors],
    ['死 Token', stats.deadOrUnusedTokens],
    ['未定义 Token', stats.undefinedTokensUsed.map((t) => `${t.token}(${t.count})`)],
    ['情绪化/事故叙事注释', stats.commentSmells.map((s) => `${s.file}:${s.line}(${s.keyword})`)],
    ['ACL / LAN 权限失配', stats.aclDiscrepancies],
    ['前后端 IPC 契约失配', stats.ipcDiscrepancies],
  ];

  let totalViolations = 0;
  for (const [label, items] of checks) {
    totalViolations += items.length;
    const statusColor = items.length === 0 ? colors.green : colors.red;
    console.log(`- ${label}: ${statusColor}${items.length}${colors.reset}${items.length ? ` -> ${items.join('; ')}` : ''}`);
  }

  if (totalViolations > 0) {
    console.log(`\n${colors.bold}${colors.red}体检失败：共发现 ${totalViolations} 项违规，门禁拦截通过。${colors.reset}\n`);
    process.exitCode = 1;
  } else {
    console.log(`\n${colors.bold}${colors.green}体检通过：0 项违规。${colors.reset}\n`);
  }
}

runDoctor();
