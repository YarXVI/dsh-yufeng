#!/usr/bin/env node
/**
 * 把 design/*.css 内联进 client.js 的样式块。
 *
 * 为什么要有这一步：
 *   · client.js 是浏览器侧单文件模块，运行期再发一个 CSS 请求（<link>）会让
 *     面板首帧无样式，而且插件被卸载/路由未就绪时样式直接丢；
 *   · 但样式又不能只在 client.js 里手写 —— panel.html 调试页也要同一套 CSS，
 *     且以后调样式不该改两份。
 * 所以：design/ 下是唯一事实源，client.js 的内联块由本脚本生成。
 *
 * 用法：
 *   node build-css.mjs          写入 client.js
 *   node build-css.mjs --check  只校验是否同步（发布前自检用）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BT = String.fromCharCode(96);
const DOLLAR_BRACE = String.fromCharCode(36) + '{';

const SOURCES = ['design/dsh-native-toolkit.css', 'design/yufeng-panel.css'];
const CLIENT = path.join(HERE, 'client.js');
const BEGIN = '/* @css:begin */';
const END = '/* @css:end */';

const parts = [];
for (const rel of SOURCES) {
  const f = path.join(HERE, rel);
  if (!fs.existsSync(f)) throw new Error('缺少样式源文件：' + rel);
  parts.push(fs.readFileSync(f, 'utf8').replace(/\s+$/, ''));
}
const css = parts.join('\n\n');

if (css.includes(BT)) throw new Error('样式里出现了反引号，无法安全内联');
if (css.includes(DOLLAR_BRACE)) throw new Error('样式里出现了美元花括号，无法安全内联');

/**
 * 注意：block 的**首行不带缩进** —— 标记前面那层缩进由原文件保留。
 * 若这里也带缩进，每跑一次就会再叠 4 个空格（第一次内联后缩进变 8、再变 12），
 * --check 就永远判定"不同步"。
 */
const block = BEGIN + '\n'
  + '    const css = String.raw' + BT + css + BT + ';\n'
  + '    ' + END;

const src = fs.readFileSync(CLIENT, 'utf8');
const i = src.indexOf(BEGIN);
const j = src.indexOf(END);
if (i < 0 || j < 0) throw new Error('client.js 里找不到 @css:begin / @css:end 标记');

const before = src.slice(0, i) + block + src.slice(j + END.length);
const changed = before !== src;
const checkOnly = process.argv.includes('--check');

if (checkOnly) {
  if (changed) {
    console.error('✗ client.js 里的内联样式与 design/*.css 不同步，请运行 node build-css.mjs');
    process.exit(1);
  }
  console.log('✓ 内联样式与 design/*.css 同步（' + css.length + ' 字节）');
} else if (changed) {
  fs.writeFileSync(CLIENT, before, 'utf8');
  console.log('✓ 已内联 ' + SOURCES.join(' + ') + ' → client.js（' + css.length + ' 字节）');
} else {
  console.log('· 已是同步状态，无需写入（' + css.length + ' 字节）');
}

// 内联后一定要过一遍语法：模板字符串里多一个反引号就整块坏掉
try {
  execFileSync(process.execPath, ['--check', CLIENT], { stdio: 'pipe' });
  console.log('✓ client.js 语法检查通过');
} catch (e) {
  console.error('✗ client.js 语法检查失败：');
  console.error(String((e && e.stderr) || e).slice(0, 2000));
  process.exit(1);
}
