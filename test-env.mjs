#!/usr/bin/env node
/**
 * test-env.mjs — 预提交本机信息（env-probe / env-tool）冒烟测试
 *
 * 只验证「探测能跑通、渲染出关键行、指纹与时间戳可用」，
 * 不校验具体数值（每台机器不同）。
 *
 * 跑法：node test-env.mjs
 */
import { createEnvProbe } from './lib/env-probe.mjs';

let pass = 0, fail = 0;
const ok = (m, extra = '') => { pass++; console.log('OK   ' + m + (extra ? '  [' + extra + ']' : '')); };
const bad = (m, extra = '') => { fail++; console.log('FAIL ' + m + (extra ? '  [' + extra + ']' : '')); };

// loadKoffi 传空函数：没有 koffi 时注册表那一路会降级，其余探测不受影响
const probe = createEnvProbe({ loadKoffi: () => null, log: () => {} });

console.log('=== 1. 完整探测 ===');
const t0 = Date.now();
let snap;
try {
  snap = await probe.ensure(true);
  ok('ensure() 返回', (Date.now() - t0) + 'ms');
} catch (e) {
  bad('ensure() 抛错', e.message);
  process.exit(1);
}
snap ? ok('快照非空', Object.keys(snap).length + ' fields') : bad('快照为空');

console.log('=== 2. 指纹 ===');
const fp = probe.fingerprint();
typeof fp === 'string' && fp.length >= 8 ? ok('fingerprint 非空', fp.slice(0, 12)) : bad('fingerprint 异常', String(fp));

console.log('=== 3. 渲染（brief）===');
const text = probe.render(snap);
typeof text === 'string' && text.length > 100 ? ok('render() 有内容', text.length + ' chars') : bad('render() 过短', text.length + ' chars');

const lines = text.split('\n');
const has = (re) => lines.some((l) => re.test(l));
has(/^os:/m) ? ok('含 os 行') : bad('缺 os 行');
has(/^shell:/m) ? ok('含 shell 行') : bad('缺 shell 行');
has(/^have:/m) ? ok('含 have（工具链）行') : bad('缺 have 行');
has(/^hw:/m) ? ok('含 hw（硬件）行') : bad('缺 hw 行');
has(/^disk/m) ? ok('含 disk（磁盘）行') : bad('缺 disk 行');
has(/^sampled:/m) ? ok('含 sampled 时间戳') : bad('缺 sampled 时间戳');

console.log('=== 4. 渲染（full）===');
const full = probe.render(snap, 'full');
full.length > text.length ? ok('full 比 brief 长', full.length + ' vs ' + text.length) : bad('full 未展开');

console.log('=== 5. 缓存 ===');
const t1 = Date.now();
await probe.ensure();
const dt = Date.now() - t1;
dt < 500 ? ok('二次 ensure 命中缓存', dt + 'ms') : bad('二次 ensure 未命中缓存', dt + 'ms');
probe.cachedAt ? ok('cachedAt 可用', new Date(probe.cachedAt).toISOString()) : bad('cachedAt 缺失');

console.log('=== 6. 输出采样 ===');
console.log(text.split('\n').slice(0, 8).map((l) => '     ' + l).join('\n'));

console.log('=== 7. 回归：which 的两种键名（Bug 1）===');
// 事故复盘：scanExecutables 只按去掉扩展名的名字建索引，而调用处写的是
// which('pwsh.exe') —— 恒为 undefined，退回字面量后 execFile 走进程 PATH 快照
// 解不到，整份本机信息降级。修法是「带/不带扩展名两种键都索引」。
const psPlain = probe.which('pwsh');
const psExt = probe.which('pwsh.exe');
psPlain === psExt ? ok('which(pwsh) 与 which(pwsh.exe) 一致', String(psPlain)) : bad('两种键名结果不一致', psPlain + ' vs ' + psExt);
// 至少能找到一个 PowerShell（本机是 Store 版 pwsh；换到只有 5.1 的机器上退到 powershell）
const pick = probe.findPowerShell();
pick && pick.path ? ok('findPowerShell 找到可执行文件', pick.source + ' -> ' + pick.path) : bad('findPowerShell 没找到任何 shell', JSON.stringify(pick && pick.tried));
pick && pick.path && /powershell|pwsh/i.test(pick.path) ? ok('找到的确实是 PowerShell') : bad('找到的不是 PowerShell', pick && pick.path);

// 优先级：Store 版（WindowsApps）应当排在 MSI 版（Program Files）之前。
// 用户机器上 PATH 里的 pwsh 就是 Store 版，优先用它，探测结果才和命令行一致。
const kid = (pick && pick.tried) || [];
const iStore = kid.findIndex((x) => /WindowsApps/i.test(x));
const iMsi = kid.findIndex((x) => /Program Files/i.test(x));
if (iStore >= 0 || iMsi >= 0) {
  (iStore >= 0 && (iMsi < 0 || iStore < iMsi))
    ? ok('Store 版排在 MSI 版之前', 'store@' + iStore + ' msi@' + iMsi)
    : bad('Store 版没有优先', 'store@' + iStore + ' msi@' + iMsi);
} else {
  ok('本机未经 known 分支（PATH 直接命中），跳过顺序断言');
}

console.log('=== 8. 回归：WSL 探测不再吐乱码（Bug 2）===');
// 事故现场：wsl -l -q 在「装了 wsl.exe 但没有发行版」时输出一整屏 UTF-16LE
// 帮助文本，被按单字节解码成「M i c r o s o f t」这种逐字符夹 NUL 的乱码，
// 混进 shell 行占掉 22% 的 token。现在改读注册表，并区分四种状态。
const wsl = snap && snap.shells && snap.shells.wsl;
wsl === null || typeof wsl === 'object' ? ok('wsl 字段形态正确', JSON.stringify(wsl)) : bad('wsl 字段异常', JSON.stringify(wsl));
if (wsl && wsl.distros !== undefined) ok('wsl 有明确状态（distros/none/unknown）');
const shellLine = text.split('\n').find((l) => l.startsWith('shell:')) || '';
shellLine.length < 120 ? ok('shell 行没有被打爆', shellLine.length + ' chars') : bad('shell 行过长（疑似乱码未清掉）', shellLine.length + ' chars');
const ctrl = [...text].filter((c) => { const n = c.codePointAt(0); return (n < 32 && n !== 10) || n === 0xFFFD; });
ctrl.length === 0 ? ok('快照无控制字符 / NUL / 替换符') : bad('快照含异常字符', ctrl.length + ' 个');
const spaced = text.match(/(?:\S \S ){4,}/g);
!spaced ? ok('快照无「逐字符夹空格」的 UTF-16 残渣') : bad('仍有 UTF-16 残渣', spaced.length + ' 段');

console.log('=== 9. 回归：降级文本带具体原因 ===');
const degraded = probe.render(null);
degraded.includes('本机信息暂不可用') && degraded.length > 40 ? ok('降级文本不是一句话', degraded.length + ' chars') : bad('降级文本仍过于笼统', degraded);
degraded.includes('未完成第一次探测') || degraded.includes('找不到') || degraded.includes('失败')
  ? ok('降级文本点出了原因') : bad('降级文本没写原因', degraded);
degraded.includes('重探') || degraded.includes('powershell') || degraded.includes('pwsh')
  ? ok('降级文本给了下一步动作') : bad('降级文本没有可执行的下一步', degraded);

console.log('');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
