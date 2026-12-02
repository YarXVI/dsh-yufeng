/**
 * dsh-toolbox 浏览器侧面板 · 0.8.0「工具箱」重构
 *
 * 单文件 React 脚本（宿主 __ModuleLoader__ 注入 react），无构建期依赖。
 *
 * ## 这一版为什么重做
 *
 * 0.7 把所有配置摊成四张卡片堆在一屏：转译、本机信息、扩展、运行信息各自
 * 一个卡片，进去就得从头滚到尾，而且「未来还会加工具」这件事根本没法扩展
 * —— 再加两个功能就变成六张卡片的瀑布。
 *
 * 现在按 DSH 原生的「列表 → 详情」组织：
 *
 *   工具箱目录（工具列表卡，每张带状态）
 *     └─ 划词转译 / 预提交本机信息 / 浏览器扩展 / 运行信息
 *
 * 加功能只需往 TOOLS 注册表里加一条，目录页与路由自动出现，无需改布局。
 *
 * ## 视觉
 *
 * 外观全部来自宿主的 --dsw-* token，组件样式复用 design/dsh-native-toolkit.css
 * （DSH 原生组件复刻，与同门插件燧心同一套），工具箱专属部分在
 * design/yufeng-panel.css。构建脚本 build-css.mjs 把两份 CSS 内联进来，
 * 运行期不发额外请求。
 *
 * ## 后端契约（不动）
 *
 *   GET  panel/state            → { config, service, langs, extension, localEnv }
 *   POST panel/config           → 改配置（providers 数组整体提交，后端按 id 保留原 key）
 *   POST panel/provider/test    → { id } 探活
 *   POST panel/toggle           → { enabled } 启停热键轮询
 *   POST panel/run              → 手动跑一次（可选 text/lang）
 *   POST panel/grab             → 只抓取不翻译（诊断）
 *   POST panel/env/refresh      → 立即重探本机信息
 *   POST panel/env/config       → { localEnv: { enabled, pollMs, detail } }
 *   POST panel/extension/prepare|open
 */
window.__ModuleLoader__.load({
  id: 'dsh-toolbox',
  factory: (require) => {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const PANEL_ID = 'dsh-toolbox-panel';
    const ROUTE = '/plugins/dsh-toolbox/panel';
    const STYLE_ID = 'dsh-toolbox-panel-style';
    const VERSION = '0.8.0';

    /**
     * 预览钩子：只在显式设置 window.__YF_PREVIEW_STATE__ 时生效。
     *
     * 用途是本地起一个静态页 + 假 state 做视觉核对（截图回归），
     * 生产环境这个全局不存在，行为与普通面板完全一致。
     */
    const PREVIEW_STATE = (typeof window !== 'undefined' && window.__YF_PREVIEW_STATE__) || null;
    const PREVIEW_VIEW = (typeof window !== 'undefined' && window.__YF_PREVIEW_VIEW__) || 'home';

    /* ======================= 样式层（由 build-css.mjs 内联，勿手改） ======================= */
        /* @css:begin */
    const css = String.raw`/* ============================================================================
 * dsh-native-toolkit.css · 「DSH 原版风格」面板工具层 v1.0.0
 *
 * 目标：给 DSH 插件面板提供一套语义化 class，外观 100% 由 DSH
 *       design-platform 的 --dsw-* token 决定。
 *
 * 来源：从同门插件 dsh-npu 内联的冻结副本（v1.9.x）裁剪而来，只保留通用
 *       .nui-* 组件，去掉全部 .dnp-* 业务样式。取值与 DSH 前端一致，
 *       御风与燧心因此是同一套视觉语言。
 *
 * 铁律（保持与上游一致）：
 *   1. 只引用 token：任何颜色/圆角/字体都写成 var(--dsw-…, 兜底)；
 *   2. 颜色字面量只允许出现在 var() 的第二参数（fallback）里；
 *   3. 不写 !important、不写 @media (prefers-color-scheme)、不写
 *      body[data-ds-dark-theme] 子选择器 —— 深浅色由 token 自己切；
 *   4. 不定义自己的 CSS 变量，避免出现第二套"事实源"；
 *   5. 不用 emoji / 渐变 / 重阴影 / 品牌蓝紫；图标一律内联 SVG + currentColor。
 *
 * 挂载方式：
 *   · client.js —— 构建脚本把本文件与 yufeng-panel.css 内联进面板脚本；
 *   · panel.html —— 通过 <link href="/plugins/dsh-toolbox/panel/ui.css"> 加载。
 *   前提：宿主已注入 design-platform token（body / body[data-ds-dark-theme]）。
 *
 * 版式来源：DSH Web 前端真实组件（switch / tag / button / tab / field）。
 * ========================================================================== */

/* ───────────────────────────── 0. 页面骨架 ───────────────────────────── */

.nui-page {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100dvh;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  padding: 20px 28px 56px;
  background: transparent;
  color: var(--dsw-alias-label-primary, #0f1115);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 14px;
  line-height: 22px;
  -webkit-font-smoothing: antialiased;
  overflow-wrap: anywhere;
}

.nui-page *,
.nui-page *::before,
.nui-page *::after {
  box-sizing: border-box;
}

/* 内容列：固定 860px 版心，页面再宽也只居中，不铺满 */

.nui-page > * {
  flex: none;
  width: 100%;
  max-width: 860px;
  margin-left: auto;
  margin-right: auto;
}

/* 页头：左（图标 + 标题/副标题），右（状态徽标 / 动作） */

.nui-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}

.nui-head-main {
  display: flex;
  gap: 12px;
  min-width: 0;
}

/* 34×34 图标砖：中性底，不用品牌色，图标用 currentColor */

.nui-mark {
  flex: none;
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-module-platform, #f5f6f7);
  color: var(--dsw-alias-label-secondary, #61666b);
}

.nui-mark > svg {
  display: block;
  width: 16px;
  height: 16px;
}

.nui-title {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--dsw-alias-label-primary, #0f1115);
}

.nui-sub {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 2px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}

.nui-head-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 2px;
}

/* 页头右上状态徽标：发丝边药丸 + 状态点 */

.nui-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  border-radius: 999px;
  background: var(--dsw-alias-bg-module-platform, #f5f6f7);
  color: var(--dsw-alias-label-secondary, #61666b);
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}

/* 文本页签 + 选中下划线（横贯的 .5px 发丝底线） */

.nui-tabs {
  display: flex;
  align-items: stretch;
  gap: 22px;
  margin: 12px 0 16px;
  border-bottom: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  overflow-x: auto;
  scrollbar-width: none;
}

.nui-tabs::-webkit-scrollbar {
  display: none;
}

.nui-tab {
  appearance: none;
  flex: none;
  margin-bottom: -.5px;
  padding: 0 1px 9px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #81858c);
  font-family: inherit;
  font-size: 14px;
  line-height: 22px;
  font-weight: 400;
  white-space: nowrap;
  cursor: pointer;
  transition: color var(--ds-transition-duration-fast, .1s) var(--ds-ease-in-out, ease),
    border-color var(--ds-transition-duration-fast, .1s) var(--ds-ease-in-out, ease);
}

.nui-tab:hover {
  color: var(--dsw-alias-label-secondary, #61666b);
}

.nui-tab[aria-selected="true"],
.nui-tab.is-active {
  color: var(--dsw-alias-label-primary, #0f1115);
  font-weight: 500;
  border-bottom-color: var(--dsw-alias-label-primary, #0f1115);
}

.nui-tab:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, #4176e6);
  outline-offset: 2px;
  border-radius: var(--dsw-radius-xs, 4px);
}

/* 页签面板容器 */

.nui-body {
  display: block;
  margin: 0;
  padding: 0;
}

/* 页脚：左侧品牌/版本（中性色，不用琥珀色品牌位），右侧说明 */

.nui-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: auto;
  padding: 14px 2px 0;
  font-size: 11.5px;
  line-height: 16px;
  color: var(--dsw-alias-label-caption, #adb2b8);
}

.nui-footer > * {
  min-width: 0;
}

/* ───────────────────────────── 1. 卡片 ───────────────────────────── */

.nui-card {
  position: relative;
  margin: 0;
  border: .5px solid var(--dsw-alias-settings-card-stroke, rgba(0, 0, 0, .16));
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-settings-card-fill, #fff);
  color: var(--dsw-alias-label-primary, #0f1115);
  overflow: hidden;
}

.nui-card-head {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 15px 16px 0;
  font-size: 13px;
  line-height: 20px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, #0f1115);
}

.nui-card-body {
  padding: 8px 16px 15px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, #61666b);
}

/* 没有 .nui-card-head 时，正文自己撑出上下内边距 */

.nui-card-body:first-child {
  padding-top: 15px;
}

/* 卡片内首行不重复 draw 上边线 */

.nui-card > .nui-rows:first-child {
  border-top: 0;
}

/* 可点击卡片（设置九宫格）：hover 用 token 交互底，不换色相 */

.nui-card.is-click {
  cursor: pointer;
  transition: background var(--ds-transition-duration-fast, .1s) var(--ds-ease-in-out, ease);
}

.nui-card.is-click:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
}

.nui-card.is-click:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, #4176e6);
  outline-offset: 2px;
}

/* 卡片右上「>」指示：用边框画，不用图标字体 */

.nui-card-go {
  margin-left: auto;
  flex: none;
  width: 7px;
  height: 7px;
  border-right: 1.5px solid var(--dsw-alias-label-tertiary, #81858c);
  border-bottom: 1.5px solid var(--dsw-alias-label-tertiary, #81858c);
  transform: rotate(-45deg);
}

/* 两栏卡片网格（设置页）：>=980 两栏，<760 单列 */

.nui-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 16px;
}

.nui-span-2 {
  grid-column: 1 / -1;
}

/* ───────────────────────────── 2. 分区 / 整宽行 ───────────────────────────── */

.nui-sect {
  margin-top: 26px;
}

.nui-sect:first-child {
  margin-top: 0;
}

.nui-sect-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 22px;
  flex-wrap: wrap;
}

.nui-sect-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary, #61666b);
}

.nui-sect-side {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}

/* 整宽行组：容器只画顶线，行画底线（DSH 设置页的真实形态） */

.nui-rows {
  margin-top: 2px;
  border-top: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
}

.nui-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 14px 0;
  border-bottom: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  min-width: 0;
}

.nui-row:last-child {
  border-bottom: 0;
}

.nui-row-main {
  flex: 1;
  min-width: 0;
}

.nui-row-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 14px;
  line-height: 22px;
  font-weight: 400;
  color: var(--dsw-alias-label-primary, #0f1115);
}

.nui-row-desc {
  margin-top: 2px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}

.nui-row-note {
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}

.nui-row-ctl {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

/* 表单型行：控件落到下一行，左对齐 */

.nui-row.is-stack {
  align-items: flex-start;
}

.nui-row.is-stack .nui-row-ctl {
  padding-top: 2px;
  justify-content: flex-start;
}

/* 行内一组控件（标签 + 输入 + 按钮） */

.nui-inline {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}

.nui-label {
  font-size: 11.5px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary, #81858c);
  white-space: nowrap;
}

/* ───────────────────────────── 3. 按钮 ───────────────────────────── */

.nui-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  margin: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-primary, #0f1115);
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
  font-weight: 400;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition: background var(--ds-transition-duration-fast, .1s) var(--ds-ease-in-out, ease),
    color var(--ds-transition-duration-fast, .1s) var(--ds-ease-in-out, ease),
    opacity var(--ds-transition-duration-fast, .1s) var(--ds-ease-in-out, ease);
}

.nui-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
}

.nui-btn:active:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1));
}

.nui-btn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, #4176e6);
  outline-offset: 2px;
}

.nui-btn:disabled,
.nui-btn[aria-disabled="true"] {
  opacity: .45;
  cursor: default;
}

.nui-btn > svg {
  display: block;
  width: 16px;
  height: 16px;
  flex: none;
}

/* 主按钮 = DSH 的「黑白对比色」按钮，不是彩色品牌按钮 */

.nui-btn.primary {
  padding: 0 12px;
  background: var(--dsw-alias-button-primary-fill, #0f1115);
  color: var(--dsw-alias-label-primary-foreground, #fff);
  font-weight: 500;
}

.nui-btn.primary:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover, #43454a);
}

.nui-btn.primary:active:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover, #43454a);
}

.nui-btn.primary:disabled {
  background: var(--dsw-alias-button-primary-dimmed, #ebeef2);
  color: var(--dsw-alias-label-primary-foreground, #fff);
  opacity: 1;
}

/* 次按钮 = 发丝描边幽灵按钮（DSH outline 形态） */

.nui-btn.secondary {
  border: .5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, .12));
  background: transparent;
  color: var(--dsw-alias-label-primary, #0f1115);
}

.nui-btn.secondary:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  border-color: var(--dsw-alias-border-l4, rgba(0, 0, 0, .16));
}

/* 幽灵按钮 = 无边框纯文字，次一级 */

.nui-btn.ghost {
  color: var(--dsw-alias-label-secondary, #61666b);
}

.nui-btn.ghost:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  color: var(--dsw-alias-label-primary, #0f1115);
}

/* 危险按钮：文字用 error token，hover 用 DSH 自带的 danger 交互底 */

.nui-btn.danger {
  color: var(--dsw-alias-state-error-primary, #ec1313);
}

.nui-btn.danger:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover-danger, rgba(236, 19, 19, .05));
}

/* 小号按钮：12/18，高度 24 */

.nui-btn.sm {
  height: 24px;
  padding: 0 8px;
  border-radius: var(--dsw-radius-xs, 4px);
  font-size: 12px;
  line-height: 18px;
}

/* 纯图标按钮 */

.nui-btn.icon {
  width: 28px;
  padding: 0;
}

.nui-btn.icon.sm {
  width: 24px;
  padding: 0;
}

/* loading：左侧 12px 转圈，文字由业务侧改成「处理中…」 */

.nui-btn.is-loading::before {
  content: "";
  flex: none;
  width: 12px;
  height: 12px;
  border: 1.5px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
  animation: nui-rot .7s linear infinite;
}

/* 独立的小转圈（非按钮内） */

.nui-spin {
  display: inline-block;
  width: 12px;
  height: 12px;
  flex: none;
  border: 1.5px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
  animation: nui-rot .7s linear infinite;
}

@keyframes nui-rot {
  to {
    transform: rotate(360deg);
  }
}

/* ───────────────────────────── 4. 开关（36×20 + 16px 圆钮） ───────────────────────────── */

.nui-switch {
  position: relative;
  flex: none;
  box-sizing: border-box;
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-border-l3, rgba(0, 0, 0, .12));
  cursor: pointer;
  transition: background var(--ds-transition-duration-fast, .1s) var(--ds-ease-in-out, ease);
}

.nui-switch::after {
  content: "";
  display: block;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--dsw-alias-switch-thumb, #fff);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary, #0f1115) 18%, transparent);
  transition: transform var(--ds-transition-duration-fast, .12s) var(--ds-ease-in-out, ease);
}

/* 选中：轨道用 label-primary（浅色主题=近黑，深色主题=近白），圆钮用前景反色 */

.nui-switch[aria-checked="true"],
.nui-switch.on {
  background: var(--dsw-alias-label-primary, #0f1115);
}

.nui-switch[aria-checked="true"]::after,
.nui-switch.on::after {
  background: var(--dsw-alias-label-primary-foreground, #fff);
  transform: translateX(16px);
}

.nui-switch:hover:not(:disabled) {
  background: var(--dsw-alias-border-l4, rgba(0, 0, 0, .16));
}

.nui-switch[aria-checked="true"]:hover:not(:disabled),
.nui-switch.on:hover:not(:disabled) {
  background: var(--dsw-alias-label-primary, #0f1115);
  opacity: .88;
}

.nui-switch:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, #4176e6);
  outline-offset: 2px;
}

.nui-switch:disabled {
  opacity: .5;
  cursor: default;
}

/* ───────────────────────────── 5. 输入框 / 下拉框 ───────────────────────────── */

.nui-input,
.nui-select {
  box-sizing: border-box;
  height: 30px;
  min-width: 0;
  padding: 0 10px;
  border: .5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, .12));
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-module-platform, #f5f6f7);
  color: var(--dsw-alias-label-primary, #0f1115);
  font-family: inherit;
  font-size: 13px;
  line-height: 18px;
  transition: border-color var(--ds-transition-duration-fast, .1s) ease,
    box-shadow var(--ds-transition-duration-fast, .1s) ease;
}

.nui-input::placeholder {
  color: var(--dsw-alias-label-tertiary, #81858c);
}

.nui-input:hover:not(:disabled),
.nui-select:hover:not(:disabled) {
  border-color: var(--dsw-alias-border-l4, rgba(0, 0, 0, .16));
}

.nui-input:focus,
.nui-select:focus {
  outline: none;
  border-color: var(--dsw-focus-ring-color, #4176e6);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-focus-ring-color, #4176e6) 18%, transparent);
}

.nui-input:disabled,
.nui-select:disabled {
  opacity: .5;
  cursor: default;
}

/* 下拉框：原生箭头去掉，用包一层 .nui-select-wrap + 边框画的 chevron */

.nui-select {
  appearance: none;
  -webkit-appearance: none;
  padding-right: 26px;
  cursor: pointer;
}

.nui-select-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
}

.nui-select-wrap::after {
  content: "";
  position: absolute;
  right: 11px;
  top: 50%;
  width: 6px;
  height: 6px;
  margin-top: -5px;
  border-right: 1.2px solid var(--dsw-alias-label-tertiary, #81858c);
  border-bottom: 1.2px solid var(--dsw-alias-label-tertiary, #81858c);
  transform: rotate(45deg);
  pointer-events: none;
}

/* 尺寸修饰：宽输入 / 数字输入 */

.nui-input.is-wide {
  width: min(100%, 420px);
}

.nui-input.is-num {
  width: 120px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.nui-input.is-mini {
  width: 84px;
}

/* ───────────────────────────── 6. 徽标 Tag ───────────────────────────── */

.nui-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 8px;
  border: 0;
  border-radius: 999px;
  background: var(--dsw-alias-bg-module-platform, #f5f6f7);
  color: var(--dsw-alias-label-secondary, #61666b);
  font-size: 11px;
  line-height: 17px;
  font-weight: 500;
  white-space: nowrap;
}

/* 四种语义色：底色 = 状态色 10~12% 混底，文字 = 状态色本身（DSH 真实实现） */

.nui-tag.ok {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 10%, transparent);
  color: var(--dsw-alias-state-success-primary, #22c55e);
}

.nui-tag.warn {
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 12%, transparent);
  color: var(--dsw-alias-state-warn-label, #dd8629);
}

.nui-tag.err {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 10%, transparent);
  color: var(--dsw-alias-state-error-primary, #ec1313);
}

.nui-tag.info {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4176e6) 10%, transparent);
  color: var(--dsw-alias-state-business-primary, #4176e6);
}

/* 中性/描边标签：无底色，只留 .5px 发丝圈 */

.nui-tag.neutral {
  background: transparent;
  box-shadow: inset 0 0 0 .5px var(--dsw-alias-border-l4, rgba(0, 0, 0, .16));
  color: var(--dsw-alias-label-tertiary, #81858c);
  font-weight: 400;
}

/* ───────────────────────────── 7. 状态点 ───────────────────────────── */

.nui-dot {
  display: inline-block;
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dsw-alias-label-caption, #adb2b8);
}

.nui-dot.ok {
  background: var(--dsw-alias-state-success-primary, #22c55e);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 16%, transparent);
}

.nui-dot.warn {
  background: var(--dsw-alias-state-warn-primary, #f59e0b);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 16%, transparent);
}

.nui-dot.err {
  background: var(--dsw-alias-state-error-primary, #ec1313);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 18%, transparent);
}

.nui-dot.idle {
  background: var(--dsw-alias-state-idle-primary, #d4d4d4);
  box-shadow: none;
}

/* 运行中：呼吸圈（唯一允许的"动效"，2.4s，低对比） */

.nui-dot.is-live::after {
  content: "";
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  border: 1.5px solid currentColor;
  box-sizing: border-box;
  animation: nui-pulse 2.4s ease-out infinite;
}

@keyframes nui-pulse {
  0% {
    opacity: .8;
    transform: scale(.6);
  }

  70%,
  100% {
    opacity: 0;
    transform: scale(1.5);
  }
}

/* ───────────────────────────── 8. 提示条 ───────────────────────────── */

.nui-note {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-module-platform, #f5f6f7);
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, #61666b);
}

.nui-note-main {
  flex: 1;
  min-width: 0;
}

/* 同类提示条相邻时自动留 8px，不需要业务侧写行内 margin */

.nui-note + .nui-note {
  margin-top: 8px;
}

.nui-note-title {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary, #0f1115);
}

.nui-note > svg {
  display: block;
  width: 16px;
  height: 16px;
  flex: none;
  margin-top: 1px;
}

/* 三色语义条：描边 = 状态色 42% + 发丝，底色 = 状态色 9% */

.nui-note.ok {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 42%, var(--dsw-alias-border-l2, rgba(0, 0, 0, .1)));
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #22c55e) 9%, transparent);
  color: var(--dsw-alias-label-primary, #0f1115);
}

.nui-note.warn {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 42%, var(--dsw-alias-border-l2, rgba(0, 0, 0, .1)));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 10%, transparent);
  color: var(--dsw-alias-label-primary, #0f1115);
}

.nui-note.err {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 46%, var(--dsw-alias-border-l2, rgba(0, 0, 0, .1)));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 9%, transparent);
  color: var(--dsw-alias-label-primary, #0f1115);
}

.nui-note.ok > svg {
  color: var(--dsw-alias-state-success-primary, #22c55e);
}

.nui-note.warn > svg {
  color: var(--dsw-alias-state-warn-primary, #f59e0b);
}

.nui-note.err > svg {
  color: var(--dsw-alias-state-error-primary, #ec1313);
}

/* ───────────────────────────── 9. 空状态 ───────────────────────────── */

.nui-empty {
  padding: 20px 16px;
  border-radius: var(--dsw-radius-sm, 8px);
  text-align: center;
  font-size: 12.5px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}

.nui-empty b {
  display: block;
  margin-bottom: 3px;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary, #61666b);
}

/* 虚线框版（"还没有数据"的区块） */

.nui-empty.is-box {
  border: .5px dashed var(--dsw-alias-border-l4, rgba(0, 0, 0, .16));
  border-radius: var(--dsw-radius-md, 12px);
}

/* ───────────────────────────── 10. 进度条 ───────────────────────────── */

.nui-progress {
  position: relative;
  height: 4px;
  margin: 8px 0 6px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-skeleton, rgba(0, 0, 0, .04));
  overflow: hidden;
}

.nui-progress > i {
  display: block;
  height: 100%;
  width: 0;
  border-radius: 999px;
  background: var(--dsw-alias-state-business-primary, #4176e6);
  transition: width var(--ds-transition-duration, .2s) var(--ds-ease-in-out, ease);
}

/* 总量未知（indeterminate）：定宽滑片，绝不假 0% */

.nui-progress.is-indet > i {
  width: 38%;
  animation: nui-slide 1.2s ease-in-out infinite;
}

@keyframes nui-slide {
  from {
    transform: translateX(-100%);
  }

  to {
    transform: translateX(320%);
  }
}

/* ───────────────────────────── 11. 文本工具 ───────────────────────────── */

.nui-mono {
  font-family: var(--ds-font-family-code, ui-monospace, Consolas, monospace);
  font-size: 11.5px;
  line-height: 17px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.nui-muted {
  color: var(--dsw-alias-label-secondary, #61666b);
}

.nui-caption {
  font-size: 11.5px;
  line-height: 16px;
  color: var(--dsw-alias-label-caption, #adb2b8);
}

.nui-spacer {
  flex: 1 1 auto;
  min-width: 0;
}

.nui-num {
  font-variant-numeric: tabular-nums;
}

/* 行内语义文字（错误/成功/警告一句话） */

.nui-err {
  color: var(--dsw-alias-state-error-primary, #ec1313);
}

.nui-ok {
  color: var(--dsw-alias-state-success-primary, #22c55e);
}

.nui-warn {
  color: var(--dsw-alias-state-warn-label, #dd8629);
}

/* ───────────────────────────── 12. 响应式 ───────────────────────────── */

/* 980 及以下：版心收窄，行距/间距收紧，仍两栏 */

@media (max-width: 980px) {
.nui-page {
    padding: 18px 20px 48px;
  }
.nui-head {
    gap: 12px;
  }
.nui-row {
    gap: 16px;
  }
.nui-tabs {
    gap: 18px;
  }
.nui-grid {
    gap: 10px;
  }
}

/* 760 以下：单列堆叠，行改成上下结构，绝不横向滚动 */

@media (max-width: 760px) {
.nui-page {
    padding: 16px 16px 40px;
  }
.nui-grid {
    grid-template-columns: 1fr;
  }
.nui-grid > .nui-span-2 {
    grid-column: auto;
  }
.nui-head {
    flex-wrap: wrap;
  }
.nui-head-actions {
    padding-top: 0;
    margin-left: auto;
  }
.nui-row {
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 8px;
  }
.nui-row-ctl {
    margin-left: auto;
  }
.nui-input.is-wide {
    width: 100%;
  }
.nui-input.is-num {
    width: 104px;
  }
.nui-footer {
    flex-wrap: wrap;
    gap: 4px;
  }
}

/* 560 以下：极窄面板，动作条占满一行 */

@media (max-width: 560px) {
.nui-row-ctl {
    width: 100%;
    justify-content: flex-start;
  }
.nui-head-actions {
    width: 100%;
    margin-left: 0;
  }
.nui-inline {
    width: 100%;
  }
}

/* 降级动效（无 !important：靠书写顺序覆盖同权重规则） */

@media (prefers-reduced-motion: reduce) {
.nui-page,
  .nui-page *,
  .nui-page *::before,
  .nui-page *::after {
    animation-duration: .001ms;
    transition-duration: .001ms;
  }
}

/* ============================================================================
 * yufeng-panel.css · 御风工具箱面板专属样式 v1.0.0
 *
 * 与 dsh-native-toolkit.css 是同一套纪律：
 *   · 颜色/圆角/字号一律 var(--dsw-…, 兜底)；
 *   · 不写 !important、不写深浅色选择器、不定义私有变量；
 *   · 图标只走内联 SVG + currentColor。
 *
 * 工具层负责「DSH 长什么样」（页头/行/按钮/开关/输入/标签），
 * 这里只补工具箱特有的三样东西：工具目录卡、步骤说明、诊断读数。
 * ========================================================================== */

/* ───────────────────────── 1. 工具目录（列表卡） ─────────────────────────
 * 未来加功能只需要往 TOOLS 注册表里加一条，这里不用动。
 * 用整行可点击卡（而不是九宫格）：工具名 + 一句话说明 + 状态徽标
 * 在一条线上左右分列，是 DSH 设置页「列表 → 详情」的形态。
 */
.yf-tools {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
}

.yf-tool {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  margin: 0;
  padding: 12px 14px;
  border: .5px solid var(--dsw-alias-border-l4, rgba(0, 0, 0, .16));
  border-radius: var(--dsw-radius-md, 12px);
  background: transparent;
  color: var(--dsw-alias-label-primary, #0f1115);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--ds-transition-duration-fast, .1s) var(--ds-ease-in-out, ease),
    border-color var(--ds-transition-duration-fast, .1s) var(--ds-ease-in-out, ease);
}

@media (hover: hover) {
  .yf-tool:hover {
    background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, .06));
  }
}

.yf-tool:active {
  background: var(--dsw-alias-interactive-bg-active, rgba(38, 49, 72, .1));
}

.yf-tool:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, #4176e6);
  outline-offset: 2px;
}

/* 32×32 图标砖：与页头 34×34 的 mark 同一语汇，小一号 */
.yf-tool-mark {
  flex: none;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-module-platform, #f5f6f7);
  color: var(--dsw-alias-label-secondary, #61666b);
}

.yf-tool-mark > svg {
  display: block;
  width: 16px;
  height: 16px;
}

.yf-tool-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.yf-tool-name {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 14px;
  line-height: 22px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary, #0f1115);
}

.yf-tool-desc {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #81858c);
}

/* 工具页返回箭头：与图标砖同高，落在标题行左侧 */
.yf-back {
  flex: none;
  margin-top: 3px;
}

/* ───────────────────────── 2. 说明 / 步骤 ───────────────────────── */

.yf-steps {
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, #61666b);
}

.yf-steps > li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}

/* 序号圆点：11px 数字，中性底，不用品牌色 */
.yf-steps > li > b:first-child,
.yf-step-no {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  border-radius: 50%;
  background: var(--dsw-alias-bg-module-platform, #f5f6f7);
  color: var(--dsw-alias-label-tertiary, #81858c);
  font-size: 10.5px;
  line-height: 16px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.yf-steps b {
  font-weight: 500;
  color: var(--dsw-alias-label-primary, #0f1115);
}

/* ───────────────────────── 3. 诊断读数 ───────────────────────── */

/* 三格统计：转译次数 / 成功 / 失败 */
.yf-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
}

.yf-stat {
  min-width: 0;
  padding: 10px 12px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-module-platform, #f5f6f7);
}

.yf-stat-k {
  font-size: 11px;
  line-height: 16px;
  letter-spacing: .02em;
  color: var(--dsw-alias-label-caption, #adb2b8);
}

.yf-stat-v {
  margin-top: 2px;
  font-size: 15px;
  line-height: 22px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-primary, #0f1115);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 等宽代码/JSON 块：可折叠，长内容自己滚 */
.yf-code {
  margin: 6px 0 0;
  padding: 10px 12px;
  max-height: 260px;
  overflow: auto;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-module-platform, #f5f6f7);
  color: var(--dsw-alias-label-secondary, #61666b);
  font-family: var(--ds-font-family-code, ui-monospace, Consolas, monospace);
  font-size: 11.5px;
  line-height: 17px;
  white-space: pre-wrap;
  word-break: break-word;
  tab-size: 2;
}

/* 路径/端点：单行省略，点击整行可选中 */
.yf-path {
  font-family: var(--ds-font-family-code, ui-monospace, Consolas, monospace);
  font-size: 11.5px;
  line-height: 17px;
  color: var(--dsw-alias-label-tertiary, #81858c);
  overflow-wrap: anywhere;
  user-select: all;
}

/* 键帽：快捷键展示用 */
.yf-kbd {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border: .5px solid var(--dsw-alias-border-l3, rgba(0, 0, 0, .12));
  border-radius: var(--dsw-radius-xs, 4px);
  background: var(--dsw-alias-bg-module-platform, #f5f6f7);
  color: var(--dsw-alias-label-secondary, #61666b);
  font-size: 11px;
  line-height: 18px;
  font-family: var(--ds-font-family-code, ui-monospace, Consolas, monospace);
}

/* 折叠区标题（「查看模型实际读到的内容」这类） */
.yf-summary {
  cursor: pointer;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #81858c);
  list-style: none;
}

.yf-summary::-webkit-details-marker {
  display: none;
}

.yf-summary::before {
  content: "";
  display: inline-block;
  width: 5px;
  height: 5px;
  margin-right: 7px;
  margin-bottom: 1px;
  border-right: 1.2px solid currentColor;
  border-bottom: 1.2px solid currentColor;
  transform: rotate(-45deg);
  transition: transform var(--ds-transition-duration-fast, .1s) ease;
}

details[open] > .yf-summary::before {
  transform: rotate(45deg);
}

@media (hover: hover) {
  .yf-summary:hover {
    color: var(--dsw-alias-label-secondary, #61666b);
  }
}

/* 页脚：版本 + 数据目录，中性 caption */
.yf-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-top: 22px;
  padding-top: 12px;
  border-top: .5px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, .1));
  font-size: 11.5px;
  line-height: 16px;
  color: var(--dsw-alias-label-caption, #adb2b8);
}

.yf-foot > * {
  min-width: 0;
}

/* 行内链接按钮（复制路径等），外观是一条下划线文字 */
.yf-linkbtn {
  appearance: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-link, #4176e6);
  font: inherit;
  font-size: 11.5px;
  line-height: 16px;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.yf-linkbtn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, #4176e6);
  outline-offset: 2px;
  border-radius: var(--dsw-radius-xs, 4px);
}

/* 保存动作条：行式设置底部右侧对齐 */
.yf-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 12px;
}

/* 表单行里的定宽控件（DSH 设置页控件靠右、宽度收敛） */
.yf-w-sm {
  width: 120px;
}

.yf-w-md {
  width: 220px;
}

/* 大宽度控件不能用百分比：它在 flex 行里，父级宽度又由内容决定，
   min(100%, 320px) 会退化成内容宽度（实测只有 160px）。
   写死 px + max-width 才既对齐又能收缩。 */
.yf-w-lg {
  width: 320px;
  max-width: 100%;
}

@media (max-width: 760px) {
  .yf-tool {
    padding: 11px 12px;
  }

  .yf-w-sm,
  .yf-w-md,
  .yf-w-lg {
    width: 100%;
  }

  .yf-stats {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .yf-foot {
    gap: 4px;
  }
}

/* 定宽控件（行内右侧）：wrap 定宽、内部 select 填满，箭头仍贴右缘 */
.nui-select-wrap.yf-w-sm,
.nui-select-wrap.yf-w-md,
.nui-select-wrap.yf-w-lg {
  max-width: 100%;
}

.nui-select-wrap.yf-w-sm > .nui-select,
.nui-select-wrap.yf-w-md > .nui-select,
.nui-select-wrap.yf-w-lg > .nui-select {
  width: 100%;
}

.yf-w-sm,
.yf-w-md,
.yf-w-lg {
  flex: none;
}

/* 顶部提示条（错误 / 操作结果）与页面内容之间留一口气 */
.nui-page > [role="status"],
.nui-page > [role="alert"] {
  margin-bottom: 12px;
}

/* 窄屏页头：状态徽标换行后靠右，而不是贴着左边缘孤独地站着。
   覆盖工具层 560px 断点里的 width:100% / margin-left:0。 */
@media (max-width: 560px) {
  .nui-head-actions {
    width: auto;
    margin-left: auto;
  }
}

/* 目录页脚与工具列表之间：列表自带 14px，页脚再收一次间距 */
.yf-tools + .yf-foot {
  margin-top: 18px;
}`;
    /* @css:end */
    /* ======================= 样式层结束 ======================= */

    /* ---------------------------------------------------------------- 数据层 --- */

    async function fetchState() {
      const r = await fetch(ROUTE + '/state', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }

    async function postPatch(path, body) {
      const r = await fetch(ROUTE + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal: AbortSignal.timeout(90000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((j && j.error) || ('HTTP ' + r.status));
      if (j && j.ok === false) throw new Error(j.error || '操作失败');
      return j;
    }

    /* ------------------------------------------------------------ 小工具 --- */

    /** 「距今多久」，用户关心的是数据新不新，不是绝对时间 */
    function formatAge(ms) {
      if (ms == null || ms < 0) return '未知';
      const s = Math.round(ms / 1000);
      if (s < 5) return '刚刚';
      if (s < 60) return s + ' 秒前';
      const m = Math.round(s / 60);
      if (m < 60) return m + ' 分钟前';
      const h = Math.round(m / 60);
      if (h < 24) return h + ' 小时前';
      return Math.round(h / 24) + ' 天前';
    }

    function formatMs(ms) {
      if (ms == null) return '—';
      return ms < 1000 ? Math.round(ms) + 'ms' : (ms / 1000).toFixed(1) + 's';
    }

    function copyText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
      } catch { /* 落到下面的兜底 */ }
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        return Promise.resolve();
      } catch {
        return Promise.reject(new Error('剪贴板不可用'));
      }
    }

    /** 草稿：只取面板负责的字段，publicConfig 不含明文 key */
    function draftFrom(config) {
      const c = config || {};
      return {
        hotkey: c.hotkey || '',
        lang: c.lang || 'en',
        mode: c.mode || 'replace',
        activeProvider: c.activeProvider || (c.providers && c.providers[0] && c.providers[0].id) || 'suxin',
        providers: (c.providers || []).map((p) => Object.assign({}, p)),
      };
    }

    /* ---------------------------------------------------------------- 图标 --- */
    /*
     * 一律 16×16 线性 SVG + currentColor：宿主不保证带图标字体，
     * 而且这样深浅色主题都不用换图。
     */
    const ico = (children, opt) => h('svg', Object.assign({
      width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none',
      stroke: 'currentColor', strokeWidth: 1.5,
      strokeLinecap: 'round', strokeLinejoin: 'round',
      'aria-hidden': 'true', focusable: 'false',
    }, opt || {}), children);

    const Icon = {
      /** 工具箱：2×2 方块，对角强调，像抽屉 */
      box: () => ico([
        h('rect', { key: 'a', x: 2.2, y: 2.2, width: 4.6, height: 4.6, rx: 1.2 }),
        h('rect', { key: 'b', x: 9.2, y: 2.2, width: 4.6, height: 4.6, rx: 1.2, opacity: .55 }),
        h('rect', { key: 'c', x: 2.2, y: 9.2, width: 4.6, height: 4.6, rx: 1.2, opacity: .55 }),
        h('rect', { key: 'd', x: 9.2, y: 9.2, width: 4.6, height: 4.6, rx: 1.2 }),
      ]),
      /** 划词转译：两条对向箭头 */
      translate: () => ico([
        h('path', { key: 'a', d: 'M2.6 5.4h10.8M10.6 2.6 13.4 5.4 10.6 8.2' }),
        h('path', { key: 'b', d: 'M13.4 10.6H2.6M5.4 7.8 2.6 10.6 5.4 13.4', opacity: .55 }),
      ]),
      /** 本机信息：芯片 */
      chip: () => ico([
        h('rect', { key: 'a', x: 4.4, y: 4.4, width: 7.2, height: 7.2, rx: 1.6 }),
        h('path', { key: 'b', d: 'M6.6 1.8v2.6M9.4 1.8v2.6M6.6 11.6v2.6M9.4 11.6v2.6M1.8 6.6h2.6M1.8 9.4h2.6M11.6 6.6h2.6M11.6 9.4h2.6', opacity: .55 }),
      ]),
      /** 浏览器扩展：拼图块 */
      puzzle: () => ico([
        h('path', { key: 'a', d: 'M6.4 2.6a1.7 1.7 0 1 1 3.4 0v1h1.7c.7 0 1.2.5 1.2 1.2v1.7h1a1.7 1.7 0 1 1 0 3.4h-1v1.7c0 .7-.5 1.2-1.2 1.2H9.8v-1a1.7 1.7 0 1 0-3.4 0v1H4.7c-.7 0-1.2-.5-1.2-1.2V4.8c0-.7.5-1.2 1.2-1.2h1.7z' }),
      ]),
      /** 运行信息：信息圈 */
      info: () => ico([
        h('circle', { key: 'a', cx: 8, cy: 8, r: 5.8 }),
        h('path', { key: 'b', d: 'M8 7.2v4.2', opacity: .75 }),
        h('circle', { key: 'c', cx: 8, cy: 4.9, r: .75, fill: 'currentColor', stroke: 'none' }),
      ]),
      /** 返回 */
      back: () => ico([h('path', { key: 'a', d: 'M9.6 3.4 5 8l4.6 4.6' })]),
    };

    /* ------------------------------------------------------------ 原子组件 --- */

    function Btn(props) {
      const cls = ['nui-btn', props.variant || '', props.size || '', props.loading ? 'is-loading' : '']
        .filter(Boolean).join(' ');
      const rest = Object.assign({}, props);
      delete rest.variant; delete rest.size; delete rest.loading; delete rest.children;
      return h('button', Object.assign({ type: 'button', className: cls }, rest), props.children);
    }

    function Tag(props) {
      const cls = ('nui-tag ' + (props.tone || '')).trim();
      return h('span', { className: cls, title: props.title || undefined },
        props.dot ? h('span', { className: 'nui-dot ' + (props.tone || 'idle') }) : null,
        props.children);
    }

    function Note(props) {
      return h('div', { className: ('nui-note ' + (props.tone || '')).trim(), role: props.role || undefined, style: props.style },
        props.children);
    }

    function Switch(props) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': !!props.checked,
        'aria-label': props.label,
        className: 'nui-switch',
        disabled: !!props.disabled,
        onClick: () => props.onChange && props.onChange(!props.checked),
      });
    }

    function Input(props) {
      const cls = ('nui-input ' + (props.className || '')).trim();
      const rest = Object.assign({}, props);
      delete rest.className; delete rest.onChange; delete rest.ariaLabel;
      return h('input', Object.assign({
        type: props.type || 'text',
        className: cls,
        value: props.value == null ? '' : props.value,
        onChange: (e) => props.onChange && props.onChange(e.target.value),
        'aria-label': props.ariaLabel || props.placeholder || undefined,
        spellCheck: false,
        autoComplete: 'off',
      }, rest));
    }

    function Select(props) {
      const wrapCls = ('nui-select-wrap ' + (props.className || '')).trim();
      const rest = Object.assign({}, props);
      delete rest.className; delete rest.onChange; delete rest.children; delete rest.ariaLabel;
      return h('span', { className: wrapCls },
        h('select', Object.assign({
          className: 'nui-select',
          value: props.value,
          onChange: (e) => props.onChange && props.onChange(e.target.value),
          'aria-label': props.ariaLabel || undefined,
        }, rest), props.children));
    }

    /** 一行设置：左侧标题/说明，右侧控件（DSH 设置页的真实形态） */
    function Row(props) {
      return h('div', { className: 'nui-row' + (props.stack ? ' is-stack' : '') },
        h('div', { className: 'nui-row-main' },
          h('div', { className: 'nui-row-title' }, props.title),
          props.desc ? h('div', { className: 'nui-row-desc' }, props.desc) : null,
          props.note ? h('div', { className: 'nui-row-note' }, props.note) : null),
        props.children ? h('div', { className: 'nui-row-ctl' }, props.children) : null);
    }

    function Section(props) {
      return h('section', { className: 'nui-sect' },
        (props.title || props.side)
          ? h('div', { className: 'nui-sect-head' },
            h('div', { className: 'nui-sect-title' }, props.title),
            props.side ? h('div', { className: 'nui-sect-side' }, props.side) : null)
          : null,
        props.children);
    }

    /** 页头：图标砖 + 标题/副标题 + 右侧状态；工具页多一个返回箭头 */
    function PageHead(props) {
      return h('div', { className: 'nui-head' },
        h('div', { className: 'nui-head-main' },
          props.back
            ? h('button', {
              type: 'button', className: 'nui-btn icon sm yf-back',
              'aria-label': '返回工具箱', title: '返回工具箱',
              onClick: props.back,
            }, Icon.back())
            : null,
          props.icon ? h('span', { className: 'nui-mark' }, props.icon()) : null,
          h('div', { style: { minWidth: 0 } },
            h('div', { className: 'nui-title' }, props.title),
            props.sub ? h('div', { className: 'nui-sub' }, props.sub) : null)),
        (props.status || props.actions)
          ? h('div', { className: 'nui-head-actions' }, props.status, props.actions)
          : null);
    }

    /** 目录页的一张工具卡 */
    function ToolCard(props) {
      const t = props.tool;
      return h('button', {
        type: 'button',
        className: 'yf-tool',
        onClick: props.onOpen,
        'aria-label': t.name + '：' + t.desc,
      },
        h('span', { className: 'yf-tool-mark' }, Icon[t.icon] ? Icon[t.icon]() : Icon.box()),
        h('span', { className: 'yf-tool-main' },
          h('span', { className: 'yf-tool-name' }, t.name,
            props.tag ? h(Tag, { tone: props.tag.tone, dot: true }, props.tag.text) : null),
          h('span', { className: 'yf-tool-desc' }, t.desc)),
        h('span', { className: 'nui-card-go' }));
    }

    /* ------------------------------------------------------ 状态 → 语义 --- */

    function serviceTag(svc) {
      if (!svc) return { tone: '', text: '读取中' };
      if (!svc.ffi) return { tone: 'err', text: 'FFI 不可用' };
      if (!svc.running) return { tone: 'warn', text: '已停用' };
      if (svc.busy) return { tone: 'warn', text: '处理中' };
      return { tone: 'ok', text: '运行中' };
    }

    function envTag(env) {
      if (!env) return { tone: '', text: '未装配' };
      if (!env.enabled) return { tone: 'warn', text: '已关闭' };
      if (env.stale) return { tone: 'warn', text: '待探测' };
      return { tone: 'ok', text: '已就绪' };
    }

    function extTag(ext) {
      if (!ext) return { tone: '', text: '未知' };
      if (ext.installed) return { tone: 'ok', text: '已准备 v' + (ext.version || '?') };
      return { tone: 'warn', text: '未准备' };
    }

    /* --------------------------------------------------------- 工具目录 --- */

    const TOOLS = [
      {
        id: 'translate', name: '划词转译', icon: 'translate',
        desc: '任何应用里划词选中，按快捷键就地转译；剪贴板自动还原。',
        tagOf: (st) => serviceTag(st && st.service),
      },
      {
        id: 'env', name: '预提交本机信息', icon: 'chip',
        desc: '模型动手前先交代这台机器的系统、工具链、显卡与网络。',
        tagOf: (st) => envTag(st && st.localEnv),
      },
      {
        id: 'extension', name: '浏览器扩展', icon: 'puzzle',
        desc: 'Edge 版翻译扩展：网页划词翻译 + 图片翻译。',
        tagOf: (st) => extTag(st && st.extension),
      },
      {
        id: 'diagnostics', name: '运行信息', icon: 'info',
        desc: '数据目录、FFI 绑定、热键轮询与转译统计。',
        tagOf: () => null,
      },
    ];

    /* ---------------------------------------------------------- 目录页 --- */

    function ToolsHome(props) {
      const { state, onOpen } = props;
      const svc = state && state.service;
      const main = serviceTag(svc);

      return h(React.Fragment, null,
        h(PageHead, {
          icon: Icon.box,
          title: '御风 · 工具箱',
          sub: 'DSH 的 Windows 工具集 —— 选一个工具进去配置。',
          status: h(Tag, { tone: main.tone, dot: true }, main.text),
        }),

        state
          ? h('div', { className: 'yf-tools' },
            TOOLS.map((t) => h(ToolCard, {
              key: t.id,
              tool: t,
              tag: t.tagOf(state),
              onOpen: () => onOpen(t.id),
            })))
          : h('div', { className: 'nui-empty is-box', style: { marginTop: 14 } },
            h('b', null, '正在读取面板状态'),
            '如果一直停在这里，说明插件后端没挂上。'),

        state && !svc
          ? h(Note, { tone: 'warn', role: 'status' }, '拿不到服务状态：面板 API 可能没挂载，工具本身仍可能在运行。')
          : null,

        h('div', { className: 'nui-row-note', style: { marginTop: 14 } },
          '以后新增的 Windows 工具都会出现在这个目录里 —— 一个工具一张卡，不用再翻长页面。'));
    }

    /* ------------------------------------------------------- 划词转译页 --- */

    function TranslatePage(props) {
      const { state, draft, busy } = props;
      const svc = (state && state.service) || {};
      const cfg = draft || {};
      const langs = (state && state.langs) || [];
      const provs = cfg.providers || [];
      const cur = provs.find((p) => p.id === cfg.activeProvider) || provs[0] || null;
      const st = serviceTag(svc);
      const stats = svc.stats || { runs: 0, ok: 0, fail: 0 };
      const last = svc.last || null;

      const patch = (k, v) => props.onPatch({ [k]: v });
      const patchProvider = (field, value) => props.onProviderPatch(cur && cur.id, { [field]: value });

      return h(React.Fragment, null,
        h(PageHead, {
          back: props.onBack,
          icon: Icon.translate,
          title: '划词转译',
          sub: '划词选中 → 按快捷键 → 就地换成译文。剪贴板会临时占用，之后自动还原（连图片/文件都备份）。',
          status: h(Tag, { tone: st.tone, dot: true }, st.text),
        }),

        state && !svc.ffi
          ? h(Note, { tone: 'err', role: 'alert' },
            'FFI 不可用（找不到 koffi，或当前不是 Windows）：转译功能已降级，其余 DSH 功能不受影响。')
          : null,

        h(Section, { title: '触发' },
          h('div', { className: 'nui-rows' },
            h(Row, {
              title: '快捷键',
              desc: '形如 Ctrl+Shift+F。改完要保存才生效。',
            },
              h(Input, {
                className: 'yf-w-sm',
                value: cfg.hotkey || '',
                placeholder: 'Ctrl+Shift+F',
                ariaLabel: '快捷键',
                onChange: (v) => patch('hotkey', v),
              })),

            h(Row, {
              title: '目标语言',
              desc: '译文要变成哪种语言。',
            },
              h(Select, {
                className: 'yf-w-md',
                value: cfg.lang || 'en',
                ariaLabel: '目标语言',
                onChange: (v) => patch('lang', v),
              }, langs.map((l) => h('option', { key: l.id, value: l.id }, l.zh)))),

            h(Row, {
              title: '交付方式',
              desc: '替换原文 = 自动粘贴回原位置；只复制 = 你自己粘。',
            },
              h(Select, {
                className: 'yf-w-md',
                value: cfg.mode || 'replace',
                ariaLabel: '交付方式',
                onChange: (v) => patch('mode', v),
              },
                h('option', { value: 'replace' }, '替换原文（自动 Ctrl+V）'),
                h('option', { value: 'copy' }, '只复制到剪贴板'))),

            h(Row, {
              title: '热键轮询',
              desc: '关掉后按快捷键不会有反应；配置保持不变，随时可以再打开。',
            },
              h(Switch, {
                checked: !!svc.running,
                label: '启用热键轮询',
                disabled: !!busy || !svc.ffi,
                onChange: props.onToggle,
              })))),

        h(Section, { title: '翻译后端', side: cur && cur.kind === 'local' ? '本机 NPU · 免 Key' : 'OpenAI 兼容接口' },
          h('div', { className: 'nui-rows' },
            h(Row, {
              title: '使用哪个后端',
              desc: '默认走燧心（本机 NPU）。没有燧心就加一个云端服务。',
            },
              h(Select, {
                className: 'yf-w-md',
                value: cfg.activeProvider || '',
                ariaLabel: '翻译后端',
                onChange: (v) => patch('activeProvider', v),
              }, provs.map((p) => h('option', { key: p.id, value: p.id },
                p.name + (p.hasKey ? '（已配 Key）' : (p.kind === 'cloud' ? '（未配 Key）' : ''))))),
              h(Btn, {
                variant: 'secondary',
                loading: busy === 'test',
                disabled: !!busy || !cur,
                onClick: () => props.onTestProvider(cur && cur.id),
              }, busy === 'test' ? '测试中…' : '测试连接')),

            cur ? h(Row, {
              title: 'API 地址',
              desc: 'OpenAI 兼容的 /v1 根地址，末尾不要带 /chat/completions。',
            },
              h(Input, {
                className: 'yf-w-lg',
                value: cur.baseUrl || '',
                placeholder: 'https://api.example.com/v1',
                ariaLabel: 'API 地址',
                onChange: (v) => patchProvider('baseUrl', v),
              })) : null,

            cur ? h(Row, {
              title: '模型名',
              desc: cur.kind === 'local' ? '燧心的翻译签位通常叫 translate。' : '例如 deepseek-chat、gpt-4o-mini。',
            },
              h(Input, {
                className: 'yf-w-md',
                value: cur.model || '',
                placeholder: cur.kind === 'local' ? 'translate' : 'deepseek-chat',
                ariaLabel: '模型名',
                onChange: (v) => patchProvider('model', v),
              })) : null,

            cur ? h(Row, {
              title: 'API Key',
              desc: cur.kind === 'local' ? '本机服务通常不需要 Key。' : (cur.hasKey ? '已配置。留空表示不修改。' : '还没配 Key。'),
              note: 'Key 只存在本机配置里，面板不会回显明文。',
            },
              h(Input, {
                type: 'password',
                className: 'yf-w-md',
                value: (props.draftKeys && props.draftKeys[cur.id]) || '',
                placeholder: cur.kind === 'local' ? '通常留空' : (cur.hasKey ? '已配置，留空不改' : 'sk-...'),
                ariaLabel: 'API Key',
                onChange: (v) => props.onDraftKey(cur.id, v),
              })) : null,

            h(Row, {
              title: '服务管理',
              desc: '加一个云端服务，或者删掉不再用的。',
            },
              h(Btn, { variant: 'secondary', disabled: !!busy, onClick: props.onAddProvider }, '添加云端服务'),
              cur && cur.kind === 'cloud'
                ? h(Btn, { variant: 'danger', disabled: !!busy, onClick: () => props.onRemoveProvider(cur.id) }, '删除此服务')
                : null))),

        h(Section, { title: '试跑' },
          h('div', { className: 'nui-rows' },
            h(Row, {
              title: '立即执行',
              desc: '「手动跑一次」会真的抓当前选中并翻译；「测试抓取」只验证能不能拿到选区。',
            },
              h(Btn, { variant: 'secondary', loading: busy === 'grab', disabled: !!busy, onClick: props.onGrab },
                busy === 'grab' ? '抓取中…' : '测试抓取'),
              h(Btn, { variant: 'secondary', loading: busy === 'run', disabled: !!busy, onClick: props.onRun },
                busy === 'run' ? '执行中…' : '手动跑一次')))),

        h(Section, { title: '使用统计', side: last ? ('最近 ' + formatMs(last.ms) + '/次') : null },
          h('div', { className: 'yf-stats' },
            h('div', { className: 'yf-stat' }, h('div', { className: 'yf-stat-k' }, '转译次数'), h('div', { className: 'yf-stat-v' }, String(stats.runs || 0))),
            h('div', { className: 'yf-stat' }, h('div', { className: 'yf-stat-k' }, '成功'), h('div', { className: 'yf-stat-v' }, String(stats.ok || 0))),
            h('div', { className: 'yf-stat' }, h('div', { className: 'yf-stat-k' }, '失败'), h('div', { className: 'yf-stat-v' }, String(stats.fail || 0)))),
          last
            ? h('div', { className: 'nui-row-note', style: { marginTop: 8 } },
              '最近一次：' + (last.ok ? ('成功 · ' + formatMs(last.ms) + ' · ' + String(last.text || '').slice(0, 40)) : ('失败 · ' + (last.error || '未知'))))
            : null),

        h('div', { className: 'yf-actions' },
          props.dirty ? h(Btn, { variant: 'ghost', disabled: !!busy, onClick: props.onReset }, '放弃修改') : null,
          h(Btn, { variant: 'primary', loading: busy === 'save', disabled: !!busy, onClick: props.onSave },
            busy === 'save' ? '保存中…' : '保存并应用')),

        h('div', { className: 'nui-row-note', style: { marginTop: 10, textAlign: 'right' } },
          '保存会重启热键轮询；正在编辑的草稿在保存前不会被后台轮询覆盖。'));
    }

    /* ------------------------------------------------------- 本机信息页 --- */

    function EnvPage(props) {
      const { state, busy } = props;
      const env = (state && state.localEnv) || null;
      const tag = envTag(env);
      const sm = (env && env.summary) || null;

      return h(React.Fragment, null,
        h(PageHead, {
          back: props.onBack,
          icon: Icon.chip,
          title: '预提交本机信息',
          sub: '让模型动手前就知道这台机器装了什么 —— 系统、shell、工具链、显卡、权限、网络可达性。',
          status: h(Tag, { tone: tag.tone, dot: true }, tag.text),
        }),

        !env
          ? h(Note, { tone: 'warn', role: 'status' }, '探测模块不可用：插件没装上 koffi 或当前不是 Windows。其余工具不受影响。')
          : null,

        // 探测失败时把**具体原因**摆出来。
        //
        // 原来这里什么都没有：标签显示「待探测」，正文是一句「本机信息暂不可用」，
        // 用户根本不知道是找不到 pwsh、还是脚本报错、还是超时。真因（which 键名
        // 不匹配导致退回字面量、再走进程 PATH 快照解不到）藏在日志里，
        // 面板上完全看不见 —— 这条 Note 就是补这个洞。
        env && env.error
          ? h(Note, { tone: 'err', role: 'alert' },
            h('b', null, '本机信息探测失败：'),
            env.error,
            env.errorDetail && env.errorDetail.tried && env.errorDetail.tried.length
              ? h('div', { className: 'nui-caption', style: { marginTop: 6 } },
                '尝试过的来源：' + env.errorDetail.tried.join(' → '))
              : null,
            h('div', { className: 'nui-caption', style: { marginTop: 6 } },
              '修法：确认 pwsh 或 powershell.exe 可执行，然后点「立即重探」；仍不行可在配置里把 localEnv.powerShell 设成绝对路径。'))
          : null,

        // 正常时也说明「这轮是用哪个 PowerShell 跑的」—— 换机器/换身份排查时有用
        env && !env.error && env.powerShell
          ? h('div', { className: 'nui-caption', style: { marginTop: 6 } },
            '本轮探测：' + env.powerShell.exe + '（来源 ' + env.powerShell.source + '）')
          : null,

        env ? h(Section, { title: '采集', side: env.ageMs != null ? ('最近 ' + formatAge(env.ageMs)) : null },
          h('div', { className: 'nui-rows' },
            h(Row, {
              title: '启用',
              desc: '关闭后不再注册 local_env 工具，也不再后台探测。',
            },
              h(Switch, {
                checked: !!env.enabled,
                label: '启用本机信息采集',
                disabled: !!busy,
                onChange: (v) => props.onEnvConfig({ enabled: v }),
              })),

            h(Row, {
              title: '刷新间隔',
              desc: '指纹比对很轻，一分钟一次几乎无开销。',
            },
              h(Select, {
                className: 'yf-w-sm',
                value: String(env.pollMs || 60000),
                ariaLabel: '刷新间隔',
                onChange: (v) => props.onEnvConfig({ pollMs: Number(v) }),
              },
                h('option', { value: '30000' }, '30 秒'),
                h('option', { value: '60000' }, '1 分钟'),
                h('option', { value: '300000' }, '5 分钟'),
                h('option', { value: '600000' }, '10 分钟'))),

            h(Row, {
              title: '默认详细程度',
              desc: 'brief 约 400 token；full 含完整版本串与路径明细。',
            },
              h(Select, {
                className: 'yf-w-md',
                value: env.detail || 'brief',
                ariaLabel: '默认详细程度',
                onChange: (v) => props.onEnvConfig({ detail: v }),
              },
                h('option', { value: 'brief' }, 'brief（推荐）'),
                h('option', { value: 'full' }, 'full（更详细）'))),

            h(Row, {
              title: '立即重探',
              desc: '刚装了工具或换了代理时用，不用等轮询。',
            },
              h(Btn, {
                variant: 'secondary',
                loading: busy === 'env',
                disabled: !!busy,
                onClick: props.onEnvRefresh,
              }, busy === 'env' ? '探测中…' : '立即重探')))) : null,

        sm ? h(Section, { title: '这一轮读到了什么' },
          h('div', { className: 'yf-stats' },
            h('div', { className: 'yf-stat' }, h('div', { className: 'yf-stat-k' }, '系统'), h('div', { className: 'yf-stat-v' }, sm.os || '—')),
            h('div', { className: 'yf-stat' }, h('div', { className: 'yf-stat-k' }, '工具链'), h('div', { className: 'yf-stat-v' }, (sm.tools || 0) + ' 项')),
            h('div', { className: 'yf-stat' }, h('div', { className: 'yf-stat-k' }, '可达平台'), h('div', { className: 'yf-stat-v' }, (sm.reach || 0) + ' 个'))),
          sm.gpu ? h('div', { className: 'nui-row-note', style: { marginTop: 8 } }, 'GPU：' + sm.gpu) : null) : null,

        env && env.text
          ? h(Section, { title: '模型实际读到的内容' },
            h('details', null,
              h('summary', { className: 'yf-summary' }, '展开这段纯文本（就是 local_env 工具的 brief 输出）'),
              h('pre', { className: 'yf-code' }, env.text)))
          : null,

        h('div', { className: 'nui-row-note', style: { marginTop: 14 } },
          '为什么值得开着：这段信息让模型省掉十几条探测命令，「能不能上 HuggingFace」「有没有管理员权限」这类判断会直接影响它的方案选择。'));
    }

    /* ------------------------------------------------------ 浏览器扩展页 --- */

    function ExtensionPage(props) {
      const { state, busy } = props;
      const ext = (state && state.extension) || { installed: false, path: '', version: '' };
      const tag = extTag(ext);

      return h(React.Fragment, null,
        h(PageHead, {
          back: props.onBack,
          icon: Icon.puzzle,
          title: '浏览器扩展',
          sub: 'Edge 版翻译扩展：网页划词翻译 + 图片翻译（漫画/竖排文本）。',
          status: h(Tag, { tone: tag.tone, dot: true }, tag.text),
        }),

        h(Section, { title: '安装' },
          h('div', { className: 'nui-rows' },
            h(Row, {
              title: '第一步 · 准备扩展文件',
              desc: '把内置的扩展拷到一个固定目录。不会碰你现有的任何扩展。',
            },
              h(Btn, {
                variant: 'secondary',
                loading: busy === 'ext',
                disabled: !!busy,
                onClick: props.onPrep,
              }, busy === 'ext' ? '准备中…' : '准备扩展文件')),

            h(Row, {
              title: '第二步 · 打开扩展页',
              desc: '打开 edge://extensions/，让 Edge 自己加载。',
            },
              h(Btn, { variant: 'secondary', disabled: !!busy, onClick: props.onOpenExt }, '打开扩展页'))),

          h('ol', { className: 'yf-steps' },
            h('li', null, h('span', { className: 'yf-step-no' }, '1'), h('span', null, h('b', null, '点「准备扩展文件」'), '，把扩展拷到固定位置。')),
            h('li', null, h('span', { className: 'yf-step-no' }, '2'), h('span', null, h('b', null, '点「打开扩展页」'), '，跳到 edge://extensions/。')),
            h('li', null, h('span', { className: 'yf-step-no' }, '3'), h('span', null, '打开右上角「开发人员模式」。')),
            h('li', null, h('span', { className: 'yf-step-no' }, '4'), h('span', null, h('b', null, '点「加载解压缩的扩展」'), '，选下面这个目录。')),
            h('li', null, h('span', { className: 'yf-step-no' }, '5'), h('span', null, '工具栏出现「DSH 翻译」图标就完成了。'))),

          ext.path
            ? h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 8, marginTop: 10 } },
              h('span', { className: 'yf-path', style: { flex: 1 } }, ext.path),
              h(Btn, { variant: 'ghost', size: 'sm', onClick: () => props.onCopy(ext.path) }, '复制路径'))
            : null),

        h(Note, { tone: 'warn', style: { marginTop: 14 } },
          '为什么不是全自动：Edge 的扩展列表带机器绑定签名，第三方写进去会被判定篡改并重置你现有的所有扩展。所以走官方支持的开发者模式，约 20 秒，零风险。'));
    }

    /* -------------------------------------------------------- 运行信息页 --- */

    function DiagnosticsPage(props) {
      const { state } = props;
      const svc = (state && state.service) || {};
      const ext = (state && state.extension) || null;
      const env = (state && state.localEnv) || null;
      const cfg = (state && state.config) || {};
      const stats = svc.stats || { runs: 0, ok: 0, fail: 0, lastMs: 0 };
      const poll = svc.poll || null;

      const raw = state
        ? JSON.stringify({
          config: cfg,
          service: Object.assign({}, svc, { langs: undefined }),
          extension: ext,
          localEnv: env ? Object.assign({}, env, { text: '[略]', refresh: undefined }) : null,
        }, null, 2)
        : '';

      return h(React.Fragment, null,
        h(PageHead, {
          back: props.onBack,
          icon: Icon.info,
          title: '运行信息',
          sub: '插件装配情况、数据目录与原始读数 —— 出问题时先看这一页。',
          status: h(Tag, { tone: svc.ffi ? (svc.running ? 'ok' : 'warn') : 'err', dot: true }, serviceTag(svc).text),
        }),

        h(Section, { title: '环境' },
          h('div', { className: 'nui-rows' },
            h(Row, { title: '数据目录', desc: '配置、扩展、缓存都在这里，与燧心同级。' },
              h('span', { className: 'yf-path', style: { maxWidth: 320 } }, cfg.dataRoot || '解析中…'),
              h(Btn, { variant: 'ghost', size: 'sm', disabled: !cfg.dataRoot, onClick: () => props.onCopy(cfg.dataRoot) }, '复制')),

            h(Row, { title: '版本', desc: '面板与插件同版本号。' },
              h('span', { className: 'nui-mono' }, 'v' + VERSION)),

            h(Row, { title: 'Win32 绑定（FFI）' },
              svc.ffi ? h(Tag, { tone: 'ok' }, '可用') : h(Tag, { tone: 'err' }, '不可用'),
              svc.source ? h('span', { className: 'nui-caption' }, svc.source) : null),

            h(Row, { title: '热键轮询' },
              svc.running ? h(Tag, { tone: 'ok' }, '运行中') : h(Tag, { tone: 'warn' }, '已停用'),
              poll ? h('span', { className: 'nui-caption' }, '间隔 ' + (poll.intervalMs || cfg.pollMs || '?') + 'ms') : null))),

        h(Section, { title: '统计', side: stats.lastMs ? ('最近一次 ' + formatMs(stats.lastMs)) : null },
          h('div', { className: 'yf-stats' },
            h('div', { className: 'yf-stat' }, h('div', { className: 'yf-stat-k' }, '转译次数'), h('div', { className: 'yf-stat-v' }, String(stats.runs || 0))),
            h('div', { className: 'yf-stat' }, h('div', { className: 'yf-stat-k' }, '成功'), h('div', { className: 'yf-stat-v' }, String(stats.ok || 0))),
            h('div', { className: 'yf-stat' }, h('div', { className: 'yf-stat-k' }, '失败'), h('div', { className: 'yf-stat-v' }, String(stats.fail || 0))))),

        h(Section, { title: '最近一次转译' },
          svc.last
            ? h('pre', { className: 'yf-code' }, JSON.stringify(svc.last, null, 2))
            : h('div', { className: 'nui-empty' }, h('b', null, '还没有记录'), '触发一次热键或点「手动跑一次」后，这里会出现最近结果。')),

        h(Section, { title: '原始状态' },
          h('details', null,
            h('summary', { className: 'yf-summary' }, '展开面板收到的完整 state（不含本机信息正文）'),
            h('pre', { className: 'yf-code' }, raw))),

        !state
          ? h(Note, { tone: 'err', role: 'alert' }, '一直拿不到 state：插件后端可能没挂上，或者面板路由被占用。')
          : null);
    }

    /* ---------------------------------------------------------- 主面板 --- */

    function PanelBody() {
      const [state, setState] = useState(PREVIEW_STATE);
      const [view, setView] = useState(PREVIEW_STATE ? PREVIEW_VIEW : 'home');
      const [err, setErr] = useState('');
      const [notice, setNotice] = useState({ tone: '', text: '' });
      const [busy, setBusy] = useState('');
      const [draft, setDraft] = useState(PREVIEW_STATE ? draftFrom(PREVIEW_STATE.config) : null);
      const [draftKeys, setDraftKeys] = useState({});
      const alive = useRef(true);
      /** 面板滚动容器：切工具页时要回到顶部，否则会停在上一页的滚动位置 */
      const pageRef = useRef(null);

      useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; };
      }, []);

      const refresh = useCallback(async () => {
        if (PREVIEW_STATE) return;
        try {
          const s = await fetchState();
          if (!alive.current) return;
          setState(s);
          setErr('');
          setDraft((d) => d || draftFrom(s.config));
        } catch (e) {
          if (alive.current) setErr(String((e && e.message) || e));
        }
      }, []);

      useEffect(() => {
        if (PREVIEW_STATE) return undefined;
        refresh();
        const t = setInterval(refresh, 2000);
        return () => clearInterval(t);
      }, [refresh]);

      /**
       * 切页：把滚动位置复位到顶部。
       *
       * 面板是整页滚动（不是每页各自一个滚动容器），不带这一步时，
       * 从长长的工具页点返回，会落在目录的中段。
       */
      useEffect(() => {
        const el = pageRef.current;
        if (el) el.scrollTop = 0;
      }, [view]);

      /**
       * Esc 返回目录。
       *
       * 只在焦点不在表单控件上时生效 —— 用户按 Esc 想取消输入时不该被弹回目录。
       */
      useEffect(() => {
        if (view === 'home') return undefined;
        const onKey = (e) => {
          if (e.key !== 'Escape') return;
          const t = e.target;
          const tag = t && t.tagName;
          if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
          setView('home');
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
      }, [view]);

      /** 提示条 8 秒后自己消失，避免一直挂着一句旧的成功消息 */
      useEffect(() => {
        if (!notice.text) return undefined;
        const t = setTimeout(() => setNotice({ tone: '', text: '' }), 8000);
        return () => clearTimeout(t);
      }, [notice]);

      const flash = (tone, text) => setNotice({ tone, text });

      const patchDraft = (patch) => setDraft((d) => Object.assign({}, d || {}, patch));

      const patchProvider = (id, patch) => {
        setDraft((d) => {
          const base = d || draftFrom(state && state.config);
          return Object.assign({}, base, {
            providers: (base.providers || []).map((p) => (p.id === id ? Object.assign({}, p, patch) : p)),
          });
        });
      };

      const addProvider = () => {
        setDraft((d) => {
          const base = d || draftFrom(state && state.config);
          const list = (base.providers || []).slice();
          const used = new Set(list.map((p) => p.id));
          let n = 1;
          while (used.has('custom' + n)) n++;
          const id = 'custom' + n;
          list.push({ id, kind: 'cloud', name: '云端 ' + n, baseUrl: '', model: '', hasKey: false });
          return Object.assign({}, base, { providers: list, activeProvider: id });
        });
        flash('', '已加一个云端服务，填好地址和模型再保存。');
      };

      const removeProvider = (id) => {
        setDraft((d) => {
          const base = d || draftFrom(state && state.config);
          const list = (base.providers || []).filter((p) => p.id !== id);
          const next = Object.assign({}, base, { providers: list });
          if (next.activeProvider === id) next.activeProvider = (list[0] && list[0].id) || '';
          return next;
        });
        setDraftKeys((k) => {
          const n = Object.assign({}, k);
          delete n[id];
          return n;
        });
      };

      const resetDraft = () => {
        setDraft(draftFrom(state && state.config));
        setDraftKeys({});
        flash('', '已放弃未保存的修改');
      };

      const save = async () => {
        if (!draft) return;
        const bad = (draft.providers || []).find((p) => !String(p.baseUrl || '').trim() || !String(p.model || '').trim());
        if (bad) {
          flash('err', '「' + (bad.name || bad.id) + '」还缺 API 地址或模型名，填完再保存（空服务不会被写入配置）。');
          return;
        }
        setBusy('save');
        try {
          const payload = Object.assign({}, draft);
          const keys = {};
          for (const [id, val] of Object.entries(draftKeys || {})) {
            if (val && String(val).trim()) keys[id] = String(val).trim();
          }
          if (Object.keys(keys).length) payload.providerKeys = keys;
          const r = await postPatch('/config', payload);
          setDraft(draftFrom(r.config || payload));
          setDraftKeys({});
          flash('ok', '已保存并应用');
          await refresh();
        } catch (e) {
          flash('err', '保存失败：' + ((e && e.message) || e));
        } finally {
          setBusy('');
        }
      };

      const toggle = async (enabled) => {
        setBusy('toggle');
        try {
          await postPatch('/toggle', { enabled: !!enabled });
          flash('ok', enabled ? '热键轮询已启用' : '热键轮询已停用');
          await refresh();
        } catch (e) {
          flash('err', '操作失败：' + ((e && e.message) || e));
        } finally {
          setBusy('');
        }
      };

      const runNow = async () => {
        setBusy('run');
        try {
          const r = await postPatch('/run', {});
          flash(r && r.ok ? 'ok' : 'err',
            r && r.ok
              ? ('成功 · ' + formatMs(r.ms) + ' · ' + String(r.text || '').slice(0, 60))
              : ('失败：' + ((r && r.error) || '未知')));
          await refresh();
        } catch (e) {
          flash('err', '执行失败：' + ((e && e.message) || e));
        } finally {
          setBusy('');
        }
      };

      const grabTest = async () => {
        setBusy('grab');
        try {
          const r = await postPatch('/grab', {});
          flash(r && r.ok ? 'ok' : 'err',
            r && r.ok ? ('抓到 ' + String(r.text || '').length + ' 字 · ' + formatMs(r.ms)) : ('没抓到：' + ((r && r.error) || '未知')));
        } catch (e) {
          flash('err', '抓取失败：' + ((e && e.message) || e));
        } finally {
          setBusy('');
        }
      };

      const testProvider = async (id) => {
        setBusy('test');
        try {
          const r = await postPatch('/provider/test', { id });
          flash(r && r.ok ? 'ok' : 'err',
            r && r.ok
              ? ('连接正常' + (r.via === 'models' ? ('（' + (r.models || 0) + ' 个模型）') : '（翻译探活）') + ' · ' + formatMs(r.ms))
              : ('连接失败：' + ((r && r.error) || '未知')));
        } catch (e) {
          flash('err', '测试失败：' + ((e && e.message) || e));
        } finally {
          setBusy('');
        }
      };

      const envConfig = async (patch) => {
        setBusy('env');
        try {
          await postPatch('/env/config', { localEnv: patch });
          flash('ok', '本机信息设置已更新');
          await refresh();
        } catch (e) {
          flash('err', '保存失败：' + ((e && e.message) || e));
        } finally {
          setBusy('');
        }
      };

      const envRefresh = async () => {
        setBusy('env');
        try {
          const r = await postPatch('/env/refresh', {});
          flash(r && r.ok ? 'ok' : 'err',
            r && r.ok ? ('已重探 · ' + formatMs(r.durationMs)) : ('重探失败：' + ((r && r.error) || '未知')));
          await refresh();
        } catch (e) {
          flash('err', '重探失败：' + ((e && e.message) || e));
        } finally {
          setBusy('');
        }
      };

      const prepExt = async () => {
        setBusy('ext');
        try {
          const r = await postPatch('/extension/prepare', {});
          if (r && r.ok) {
            flash('ok', '已准备 ' + ((r.result && r.result.files) || 0) + ' 个文件，可以去 Edge 里加载了');
            await refresh();
          } else {
            flash('err', '准备失败：' + ((r && r.error) || '未知'));
          }
        } catch (e) {
          flash('err', '准备失败：' + ((e && e.message) || e));
        } finally {
          setBusy('');
        }
      };

      const openExt = async () => {
        try {
          const r = await postPatch('/extension/open', {});
          if (r && r.opened) flash('ok', '已打开扩展页 —— Edge 里应该多了个标签');
          else flash('warn', '自动打开失败（' + ((r && r.via) || '?') + '）。请手动访问 edge://extensions/');
        } catch (e) {
          flash('warn', '打开失败，请手动访问 edge://extensions/');
        }
      };

      const copy = async (text) => {
        if (!text) return;
        try { await copyText(text); flash('ok', '已复制'); }
        catch { flash('err', '复制失败'); }
      };

      const cfg = (state && state.config) || {};
      const dirty = !!draft && !!(state && state.config) && JSON.stringify(draft) !== JSON.stringify(draftFrom(state.config));

      const common = {
        state,
        busy,
        onBack: () => setView('home'),
        onCopy: copy,
      };

      let page = null;
      if (view === 'translate') {
        page = h(TranslatePage, Object.assign({}, common, {
          draft,
          draftKeys,
          dirty,
          onPatch: patchDraft,
          onProviderPatch: patchProvider,
          onDraftKey: (id, v) => setDraftKeys((k) => Object.assign({}, k, { [id]: v })),
          onAddProvider: addProvider,
          onRemoveProvider: removeProvider,
          onSave: save,
          onReset: resetDraft,
          onToggle: toggle,
          onRun: runNow,
          onGrab: grabTest,
          onTestProvider: testProvider,
        }));
      } else if (view === 'env') {
        page = h(EnvPage, Object.assign({}, common, {
          onEnvConfig: envConfig,
          onEnvRefresh: envRefresh,
        }));
      } else if (view === 'extension') {
        page = h(ExtensionPage, Object.assign({}, common, {
          onPrep: prepExt,
          onOpenExt: openExt,
        }));
      } else if (view === 'diagnostics') {
        page = h(DiagnosticsPage, Object.assign({}, common, {}));
      } else {
        page = h(ToolsHome, { state, onOpen: setView });
      }

      return h('div', { className: 'nui-page', 'data-dtb-view': view, ref: pageRef },
        err
          ? h(Note, { tone: 'err', role: 'alert' },
            h('span', null, '连不上面板 API：' + err + ' '),
            h(Btn, { variant: 'ghost', size: 'sm', onClick: refresh }, '重试'))
          : null,
        notice.text
          ? h('div', { role: 'status' },
            h(Note, { tone: notice.tone === 'warn' ? 'warn' : (notice.tone === 'err' ? 'err' : (notice.tone === 'ok' ? 'ok' : '')) },
              notice.text))
          : null,
        page,
        h('div', { className: 'yf-foot' },
          h('span', null, '御风 v' + VERSION + (view === 'home' ? ' · 工具箱' : '')),
          cfg.dataRoot ? h('span', { className: 'yf-path' }, cfg.dataRoot) : null));
    }

    /* ---------------------------------------------------------- 侧边栏 --- */

    /**
     * 侧边栏图标：四个方块，与 icon.svg 同一语汇（工具箱）。
     *
     * 侧边栏只给 18px，所以去掉内部留白，只留 2×2 的主结构；
     * currentColor 让图标自动跟随主题。
     */
    function ToolboxGlyph(props) {
      const s = (props && props.size) || 18;
      return h('svg', {
        width: s, height: s, viewBox: '0 0 18 18', fill: 'none',
        'aria-hidden': 'true', 'data-testid': 'dtb-glyph',
      },
        h('rect', { x: 1.2, y: 1.2, width: 6.6, height: 6.6, rx: 1.8, fill: 'currentColor', opacity: .95 }),
        h('rect', { x: 10.2, y: 1.2, width: 6.6, height: 6.6, rx: 1.8, fill: 'currentColor', opacity: .5 }),
        h('rect', { x: 1.2, y: 10.2, width: 6.6, height: 6.6, rx: 1.8, fill: 'currentColor', opacity: .5 }),
        h('rect', { x: 10.2, y: 10.2, width: 6.6, height: 6.6, rx: 1.8, fill: 'currentColor', opacity: .95 }),
      );
    }

    /* -------------------------------------------------------- mounting --- */

    function ensureStyle() {
      let style = document.getElementById(STYLE_ID);
      if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        document.head.appendChild(style);
      }
      style.textContent = css;
    }

    function apply(ctx) {
      ensureStyle();
      const registerAll = () => {
        const stopPanel = ctx.slots.register({ name: 'main', key: PANEL_ID, inject: () => ({ ctx }) }, PanelBody);
        let stopEntry;
        try {
          /**
           * order 45 —— 排在燧心（43）、灾备（44）之后：
           * 它是辅助工具箱，不该抢在核心功能前面。
           */
          stopEntry = ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 45,
            label: () => '御风',
          }, ToolboxGlyph);
        } catch (e) {
          stopPanel();
          throw e;
        }
        return () => { try { stopEntry(); } finally { stopPanel(); } };
      };
      ctx.effect(
        () => (typeof ctx.slots.inject === 'function'
          ? ctx.slots.inject('main', () => ctx.slots.inject('sidebar.panellist', registerAll))
          : registerAll()),
        'dsh-toolbox: 面板'
      );
    }

    return { apply, inject: ['slots', 'layout'], name: 'dsh-toolbox', version: VERSION, theme: 'auto' };
  },
});
