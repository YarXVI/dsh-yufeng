# 仓库结构

> 这是一个 DSH 插件仓库，可直接被 `dsh plugin-market` 索引引用。

## 目录

```
dsh-yufeng/
  package.json        包清单（name=dsh-toolbox）
  cordis.patch.yml    装配层（dsh.bundle.patch 指向它）
  index.js            宿主入口：export name / inject / apply
  client.js           浏览器侧（侧边栏 React 面板，样式内联）
  design/             面板样式源文件（唯一事实源）
    dsh-native-toolkit.css  DSH 原生组件层（.nui-*，token 化）
    yufeng-panel.css        工具箱专属样式（目录卡 / 步骤 / 代码块）
  build-css.mjs       把 design/*.css 内联进 client.js（--check 校验同步）
  icon.svg            512×512 图标
  panel.html          独立调试页
  lib/                业务实现（11 个模块）
  edge-ext/           内置的 Edge 翻译扩展（77 文件，892 KB）
  test-*.mjs          自测脚本（不需要依赖，直接 node 跑）
  _index.json         DSH 插件索引（格式 1，含本插件条目）
```

## 安装方式（git）

DSH 插件索引里 source 用 git 时，会按下面方式安装：

```
git+https://github.com/YarXVI/dsh-yufeng.git#<commit>
```

## 本地开发

```bash
# 软链到 profile（DSH 从 profile 的 node_modules 找插件）
mklink /J %USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-toolbox <本仓库路径>

# 或用 pnpm
# 在 profile 的 package.json 里加：
#   "dsh-toolbox": "link:./plugins/dsh-toolbox"
```

## 面板结构

工具箱目录 → 工具页。没有路由库，就是一个 `view` 状态：

```js
const TOOLS = [
  { id, name, icon, desc, tagOf(state) },   // 目录页的一张卡
]
```

新增工具 = 往 `TOOLS` 加一条 + 在 `PanelBody` 里加一个 `view === 'xxx'` 分支；
目录页、状态徽标、返回链、页脚都是自动的。

样式：颜色/字号/圆角全部走宿主 `--dsw-*` token（深浅色由 token 自己切）；
组件层在 `design/dsh-native-toolkit.css`，工具箱专属在 `design/yufeng-panel.css`。
改完样式必须 `node build-css.mjs` 才会内联进面板，`--check` 可校验是否同步。

## 自测

```bash
node test-core.mjs        # 核心逻辑（不依赖模型）
node test-paths.mjs       # 路径解析 + 迁移
node test-ext.mjs         # Edge 扩展准备
node test-provider.mjs    # 多后端配置
node test-lib.mjs         # FFI + 剪贴板 + 热键（需要燧心可用）
```
