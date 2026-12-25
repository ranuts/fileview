# @ranui/preview

[English](README.md) | [中文](README.zh-CN.md)

[![npm version](https://img.shields.io/npm/v/@ranui/preview.svg)](https://www.npmjs.com/package/@ranui/preview)
[![npm downloads](https://img.shields.io/npm/dt/@ranui/preview.svg)](https://www.npmjs.com/package/@ranui/preview)
[![CI](https://github.com/ranuts/fileview/actions/workflows/ci.yml/badge.svg)](https://github.com/ranuts/fileview/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

无框架依赖的浏览器自定义元素（`<r-preview>`），用于在客户端直接预览 **PDF** 与 **Office**（`DOCX`、`XLSX`、`XLS`、`PPTX`）文档。PDF 通过内置 PDF.js 6.5 在本地渲染；Office 文档交由可配置的文档编辑器 iframe 呈现，组件本身不需要账号体系或后端文件转换服务。

## 安装 `@ranui/preview` 后的实际使用效果

| 业务页面集成（`<r-preview>` 触发按钮）                | 本地 PDF 预览弹窗（`pdf-mode="virtual"`）         |
| ----------------------------------------------------- | ------------------------------------------------- |
| ![业务页面集成效果](docs/images/host-app-trigger.png) | ![本地 PDF 预览弹窗](docs/images/pdf-preview.png) |

| Word `.docx` 只读预览（`readonly` 模式）                    | 移动端自适应（`390×844` + 安全区域）                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------ |
| ![Word docx 只读预览](docs/images/office-docx-readonly.png) | <img src="docs/images/mobile-preview.png" alt="移动端 PDF 预览" width="260" /> |

## 核心特性

- **零框架绑定，一个标签即可接入**：原生 HTML、React、Vue、Svelte、Angular 及 UMD `<script>` 均可直接使用。
- **本地 PDF 渲染**：内置 PDF.js 6.5 Worker 与本地 CMap、标准字体及 WASM 资源，不请求任何外部 PDF CDN。
- **长文档内存可控**：开启 `pdf-mode="virtual"` 后仅渲染可视区域及缓冲区（最多保留 6 个活跃画布），结合二分查找与 `requestAnimationFrame` 合帧，长 PDF 滚动更流畅。
- **Office 预览与热切换只读模式**：通过可自托管的编辑器 iframe 支持 `DOCX`/`PPTX`/`XLSX`/`XLS`，打开期间切换 `readonly` 或 `closeable` 会保留未保存的编辑内容。
- **无障碍与多端适配**：完整支持键盘操作（`Enter`/`空格` 打开、`Escape` 关闭、`Tab` 焦点循环与焦点恢复）、暗黑模式及移动端动态视口／安全区域适配。
- **稳健的文件解析**：自动识别 `Content-Disposition` 响应头文件名、带参数的 MIME 类型（如 `application/pdf; charset=utf-8`）、`blob:` URL，并安全容错非法 `%` 编码路径。

## 快速开始

### 1. 安装

```sh
npm install @ranui/preview
# 或
pnpm add @ranui/preview
```

### 2. 自动注册（原生 HTML / Vanilla JS）

```ts
import '@ranui/preview';
await customElements.whenDefined('r-preview');
```

```html
<r-preview src="/reports/annual.pdf" label="打开年度报告">打开报告</r-preview>
```

给已连接的元素设置 `src` 会立即打开弹窗；关闭后点击触发元素可以重新打开。跨域文件需要文件服务器允许 CORS。

## 常见使用场景

### React / Next.js（SSR 安全的手动注册）

`@ranui/preview/manual` 入口在导入时不会注册任何自定义元素，可安全在 SSR 环境引入，再于客户端（如 `useEffect`）中完成注册：

```tsx
import { useEffect } from 'react';
import { registerPreview } from '@ranui/preview/manual';

export function ReportButton() {
  useEffect(() => {
    void registerPreview('r-preview');
  }, []);

  return (
    <r-preview src="/reports/q4.pdf" pdf-mode="virtual" label="打开季度报告">
      预览季度报告
    </r-preview>
  );
}
```

### Vue 3 / Nuxt

先在模板编译器中将自定义标签声明为原生自定义元素，再在客户端启动或 `onMounted` 中注册：

```ts
// vite.config.ts，使用 @vitejs/plugin-vue
vue({
  template: {
    compilerOptions: {
      isCustomElement: (tag) => tag === 'app-file-preview',
    },
  },
});
```

```vue
<script setup lang="ts">
import { onMounted } from 'vue';
import { registerPreview } from '@ranui/preview/manual';

onMounted(() => {
  void registerPreview('app-file-preview');
});
</script>

<template>
  <app-file-preview src="/slides/deck.pptx" readonly>查看演示文稿</app-file-preview>
</template>
```

### 本地文件选择（`<input type="file">`）与 Blob URL

Blob URL 必须带有受支持的 MIME 类型（标准 PDF/Office 文件浏览器会自动填充 `File.type`）。替换文件或销毁所属页面时，请释放旧的对象 URL：

```ts
import '@ranui/preview';

const input = document.querySelector<HTMLInputElement>('#picker')!;
const preview = document.querySelector('r-preview')!;
let currentUrl: string | undefined;

input.addEventListener('change', () => {
  const file = input.files?.[0];
  if (!file) return;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(file);
  preview.src = currentUrl;
});
```

### 长篇多页 PDF（`pdf-mode="virtual"`）

对于几十至数百页的长 PDF，建议显式启用虚拟模式，将活跃画布数量控制在最多 6 个：

```html
<r-preview src="/manuals/handbook-200p.pdf" pdf-mode="virtual">阅读手册</r-preview>
```

### Office 只读模式与运行时切换

添加 `readonly` 属性即可以只读模式打开 Office 文档。预览期间动态修改 `readonly` 会直接通过 `document:set-readonly` 更新当前编辑器，无需重载文件，也不会丢失未保存内容：

```html
<r-preview id="doc" src="/contracts/msa.docx" readonly>审阅合同</r-preview>
```

```ts
const doc = document.querySelector<HTMLElement & { readonly: boolean }>('#doc')!;
doc.readonly = false; // 原地切换为可编辑模式
```

### 内嵌预览模式（`display="inline"`）

无需弹出全屏遮罩，直接把预览器嵌入页面容器或分栏面板中；可配合 `toolbar="false"`、`downloadable="false"`、`text-layer="false"` 精细控制顶栏与交互能力：

```html
<r-preview
  src="/reports/q4.pdf"
  display="inline"
  pdf-mode="virtual"
  downloadable="false"
  style="height: 640px"
></r-preview>
```

### 编程式控制与事件监听（`load` / `error`）

```ts
const preview = document.querySelector('r-preview')!;

preview.addEventListener('load', () => {
  console.log('预览就绪');
});

preview.addEventListener('error', (event) => {
  console.error('预览失败:', (event as CustomEvent).detail);
});

preview.src = '/api/download?id=42'; // 自动支持 Content-Disposition 与带参数 MIME
// 注册完成后可通过方法手动打开或关闭：
preview.showPreview();
preview.closePreview();
```

### 自定义标签名与类型收窄

`document.createElement('r-preview')` 具备完整的 TypeScript `PreviewElement` 类型。手动注册遇到已被宿主占用的标签时，可能返回其他组件的构造函数，创建实例前可使用 `isPreviewConstructor` 收窄类型：

```ts
import { registerPreview, isPreviewConstructor } from '@ranui/preview/manual';

const Preview = await registerPreview('app-file-preview');
if (isPreviewConstructor(Preview)) {
  const element = new Preview();
  element.pdfMode = 'virtual';
  document.body.append(element);
}
```

原有 `import { preview } from '@ranui/preview'` 命名空间、`@ranui/preview/preview` 入口和 UMD 的 `ranui.preview` 保持可用。

## API

| 属性                       | 默认值                      | 行为                                                                            |
| -------------------------- | --------------------------- | ------------------------------------------------------------------------------- |
| `src`                      | 无                          | PDF、DOCX、PPTX、XLSX、XLS 文件 URL；赋值后打开预览                             |
| `display`                  | `modal`                     | `modal` 全屏弹窗，或 `inline` 直接内嵌在元素容器内                              |
| `baseUrl` / `baseurl`      | `https://edit.chaxus.com`   | Office 编辑器页面地址，可以带路径和查询参数                                     |
| `readonly`                 | `false`                     | 显式启用 Office 只读模式；空属性或 JS 属性 `true` 启用，`readonly="false"` 关闭 |
| `closeable`                | 启用                        | `closeable="false"` 隐藏关闭按钮，同时禁用 `Escape` 关闭                        |
| `downloadable`             | 启用                        | `downloadable="false"` 隐藏顶栏下载按钮                                         |
| `toolbar`                  | 启用                        | `toolbar="false"` 隐藏顶部工具栏（适合 `display="inline"` 自定义外框场景）      |
| `pdfMode` / `pdf-mode`     | `eager`                     | PDF 全页渲染（`eager`），或显式设置 `virtual` 按可见区域渲染                    |
| `textLayer` / `text-layer` | `true`                      | 是否渲染可选择的 PDF 透明文字层；`text-layer="false"` 切换为纯画布渲染          |
| `label`                    | 触发元素文字或 Preview file | 触发元素的无障碍名称（`aria-label`）                                            |

- `src`、`label`、`baseUrl`、`closeable` 保留字符串属性约定；`readonly` 为布尔属性；`pdfMode` 接受 `'eager' | 'virtual'`。注册完成前可使用 HTML 属性。
- 默认 PDF 所有页面绘制完成、虚拟模式首屏及缓冲区域绘制完成，或 Office 编辑器确认打开成功后，触发一次 `load`。
- 下载、格式或编辑器错误触发一次 `error`，其 `detail` 为错误对象。两个事件均可冒泡并穿过 Shadow DOM（`composed: true`）。
- 替换来源、关闭、移除元素会取消当前操作，旧操作不会再发完成事件。每个实例独立管理弹窗、iframe 和 worker。

## Office 编辑器与只读模式

Office 渲染由 iframe 部署负责。当前 [document 项目](https://github.com/ranuts/document) 提供 `document:*` 嵌入接口：组件先用 `document:get-state` 检测，再用 `document:open-file` 传递浏览器 `File` 和 `readonly` 配置，等待相同请求 ID 的 `document:opened` 或 `document:error`，且只接受目标 iframe 与配置源站的响应。

使用 `RENDER_OFFICE` 分块协议的旧自托管部署在默认可编辑模式下继续兼容；因旧编辑器没有只读接口，请求只读会明确提示升级部署。预览过程中修改 `readonly` 通过 `document:set-readonly` 更新当前编辑器，保留未保存编辑内容；修改 `closeable` 只更新弹窗控件。模式切换失败会触发 `error` 并保留原有编辑器。只读约束的是编辑器的编辑行为，无法阻止拥有文件的用户下载或复制内容。

## PDF 渲染与内存

PDF 画布随容器宽度缩放。每页画布的 DPR 上限为 2，像素上限为 4,194,304，单边上限为 8,192 像素。超大页面会降低分辨率以限制单页分配；默认 `eager` 模式在所有页面绘制完成后发出 `load`，总画布内存会随页数增加。

长文档可设置 `<r-preview pdf-mode="virtual" src="/long.pdf">`。虚拟模式保留页面高度占位，结合二分查找与 `requestAnimationFrame` 合帧按需绘制可见区域及缓冲区，同时最多保留 6 个画布；滚动和容器尺寸变化会自动重绘。worker 保留到关闭预览、替换来源或移除元素。首屏 `load` 之后的渲染失败仍会触发 `error`。

## 内网和离线部署

- **PDF：** 部署完整 `dist`。PDF.js API、worker 和 `dist/pdfjs/{cmaps,standard_fonts,wasm}` 均从本地加载，不请求 PDF CDN。保留相对目录结构；若打包器移动了 JavaScript，也需要将 `pdfjs/` 放到输出的 ES 入口旁边，UMD 则放到 `umd/` 的上一级。
- **Office：** 将 document 编辑器的完整静态产物部署到内网，包括 WASM 引擎、Office 编辑器脚本、字体及其他资产，再设置 `baseUrl="https://office.internal.example/editor"`。`baseUrl` 是编辑器页面地址，不能只填 WASM 文件地址；组件不会替你复制或代理编辑器依赖。纯静态部署即可运行，无需额外的文件转换后端。
- 预览页面、文件和编辑器资产都需要在内网 HTTP(S) 环境可达，允许 iframe 嵌入和所需的 CORS 请求。PDF worker 的 CSP 需要允许 `worker-src blob:`，WASM 使用 `application/wasm` MIME；编辑器自身的 CSP 需另行配置。
- 远程 Office `baseUrl` 对应的 iframe 可以访问传入的文件；文件不能离开内网时，应使用自己的内网编辑器部署。

PDF 预览不会创建 Office iframe；仅注册组件、放置未打开的组件，也不会请求默认远程 Office 地址。

## 兼容与迁移

- **0.5.0** 新增 `display="inline"` 内嵌预览模式、可选复制的 PDF `TextLayer` 文字层（支持 `text-layer` 控制）、`toolbar` 与 `downloadable` 显隐控制属性，以及内嵌模式下的 `Ctrl/Cmd + / - / 0` 快捷键缩放。
- **0.4.0** 新增统一预览顶部工具栏（文件徽章、文件名、Office `Read-only` 标签、一键下载、PDF 页码指示与 `50%–200%` 缩放控制）、O(log N) 虚拟 PDF 滚动优化、`Content-Disposition` 与带参数 MIME 解析，并将 `pdfjs-dist` 升级至 6.5.438、`ranuts` 升级至 0.5.8。
- **0.3.0** 保留默认 PDF 全页完成语义，新增可选虚拟渲染；弹窗控件与只读切换保留当前 Office 编辑器；移除了未使用的生产依赖 `ranui` 和旧样式转换插件。
- **0.2.0** 保留自动注册和现有 URL 属性，新增可选手动注册和只读模式；PDF.js 由内置 3.2 升至 6.4。CI 验证当前 Chromium、Firefox、WebKit；开发和构建工具要求 Node.js 24+。
- 如果旧项目仍使用 `https://ranuts.github.io/document`，请换成最终编辑器地址（跨域跳转与固定源站的 iframe 通信不兼容）。

## 开发与发布

```sh
pnpm install --frozen-lockfile # pnpm 11.6.0，Node 24+
pnpm exec playwright install
pnpm typecheck
pnpm format:check
pnpm test
pnpm test:release
pnpm build
pnpm test:package
```

包验证会在隔离目录安装实际 tarball，检查严格 TypeScript（`NodeNext`、`Bundler`、React TSX）、手动入口 SSR、公开入口、`publint --strict` 和 PDF 资产。GitHub CI 执行三端浏览器回归与包验证。发布正式 GitHub Release 后，发布流程会验证并发布同一个 tarball（含 SHA-512 完整性校验与 npm 可信发布）。

真实 Office 测试与覆盖边界见 [0.3.0 验证报告](docs/verification-0.3.0.md) 和 [0.2.0 报告](docs/verification-0.2.0.md)。

变更见 [CHANGELOG.md](CHANGELOG.md)，许可证为 [AGPL-3.0](LICENSE)。
