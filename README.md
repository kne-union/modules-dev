# modules-dev

### 描述

用于辅助在项目内启动一个规范化组件开发的环境

### 安装

```shell
npm i --save @kne/modules-dev
```

### 概述

modules-dev 是一个强大的组件开发辅助工具，为你的远程组件或前端库项目提供完整的开发环境。无论是实时预览组件示例，还是生成可集成到文档系统的代码，modules-dev 都能轻松应对。

#### 核心特性

- **零配置开箱即用**：基于 Craco 封装的构建插件，支持远程组件和组件库两种场景
- **实时预览**：开发环境支持组件示例的实时预览，所见即所得
- **文档自动生成**：解析各组件 `doc/`，生成组件 README，并写入项目根 `docs/{PascalName}.md`；根 README 的 DOC_MD 段仅保留名称、简介与相对链接（GitHub 可点）
- **命令行工具**：提供 `modules-dev-create` 和 `modules-dev-libs-init` 快速创建组件目录结构
- **模块联邦支持**：内置 Webpack Module Federation 支持，方便远程组件开发
- **灵活的路径配置**：通过环境变量自定义组件目录和别名
- **开发服务发现远程组件**：`CracoRemoteComponentsPlugin` 让本地 `craco start` 提供 `GET /remote-module-config.json`（`{ name, url, tpl, version }`，与 `@kne/npm-tools entryHtml` 的构建产物同构，`url` 取当前请求的 origin 加 `MODULES_DEV_PUBLIC_URL`），宿主（如应用中心关联应用）本地联调无需先构建
- **开发终端与日志 MCP**：开发导航提供「终端」页，收集浏览器 console、后端 `--cmd` 输出和编译诊断；`/modules-dev-mcp` 用官方 Streamable HTTP MCP 按时间查询，并用 SSE 持续输出新日志

#### 应用场景

1. **远程组件开发**：在开发远程组件时提供实时预览环境，组件发布后可集成到 kne-union 文档系统
2. **组件库开发**：为前端组件库提供统一的示例展示和文档生成能力
3. **业务项目调试**：在开发模式下集成示例预览，快速验证组件功能

#### 构建工具使用

##### 远程组件项目

在项目的 `craco.config.js` 中配置 CracoRemoteComponentsPlugin：

```js
const {CracoRemoteComponentsPlugin} = require("@kne/modules-dev");

module.exports = {
    plugins: [{
        plugin: CracoRemoteComponentsPlugin
    }]
};
```

##### 组件库项目

在示例目录的 `example/craco.config.js` 中配置 CracoLibsExamplePlugin：

```js
const {CracoLibsExamplePlugin} = require("@kne/modules-dev");

module.exports = {
    plugins: [{
        plugin: CracoLibsExamplePlugin
    }]
};
```

#### Example 组件使用

##### 远程组件库项目

```jsx
import createEntry from "@kne/modules-dev/dist/create-entry";
import "@kne/modules-dev/dist/create-entry.css";
import readme from "readme";

const ExampleRoutes = createEntry.ExampleRoutes;

const App = ({preset, themeToken, ...props}) => {
    return (<HashRouter>
        <ExampleRoutes
            {...props}
            paths={[{
                key: "components", path: "/", title: "首页",
            },]}
            preset={preset}
            themeToken={themeToken}
            readme={readme}
        />
    </HashRouter>);
};
```

##### 业务项目集成开发模式

```jsx
if (process.env.NODE_ENV === 'development') {
    import('@kne/modules-dev/dist/create-entry.css');
    import('@kne/modules-dev/dist/create-entry').then(module => {
        const Entry = module.default(App);
        root.render(<Entry preset={globalPreset} projectName="erc" themeToken={globalPreset.themeToken}/>);
    });
} else {
    root.render(
        <BrowserRouter>
            <App/>
        </BrowserRouter>
    );
}
```

业务项目的开发导航会嗅探 `/open-api.json`，只有拿到文档才显示「接口」；拿不到就不显示。`createEntry(App, { apiDoc: false })` 可关闭。组件库示例走 `ExampleRoutes`，不会出现这一项。开发导航在接口后提供「终端」页。顶栏显示当前项目目录，以及上次编译的耗时和完成时间。Local 地址行右侧的「安装 MCP」会弹出常见 AI 客户端的安装指引。开发服务通过 `/modules-dev-mcp` 暴露 Streamable HTTP MCP：`get_logs` 按时间查询缓存日志，`watch_logs` 用 SSE 持续输出新日志。终端状态栏的「操作日志」开关打开后，列表记录业务页面的点击、输入、提交和路由变化；`modules-dev-*` 页面上的操作不计入。两个日志开关保存在开发服务上，打开后所有浏览器和窗口都会记录，重启开发服务后仍保持。页面、控件和字段详情（控件带可用于 `document.querySelector` 的 `selector`，空字段不写入）写入系统临时目录 `modules-dev-actions` 下的缓存文件，密码仍记为 `***`。「请求日志」开关打开后，列表记录页面发出的 `fetch` 和 `XMLHttpRequest` 的方法、地址、状态码和耗时。请求头、请求正文、响应头和响应正文写入系统临时目录 `modules-dev-requests` 下的缓存文件。两个目录下都按开发服务的进程号分子目录，多个项目同时运行互不影响。两类日志的 `detail` 字段都是缓存文件的绝对路径。弹窗里选中一条会读取对应文件，并用 JSONView 展示；请求日志可以「重放」（非 GET / HEAD / OPTIONS 请求先确认，正文记录不完整的不能重放），导航显示「接口」时还可以用「接口文档」打开当前这一条接口的文档；MCP 用 `source=action` 或 `source=request` 查到 `detail` 后可自行读取该文件。`/modules-dev-logs`、`/modules-dev-mcp`、采集脚本和热更新请求不计入。缓存默认 5000 条，超出后丢掉最旧记录，对应的操作或请求详情文件一并删除。开发服务关闭前会清掉操作日志、请求日志和这两类缓存文件；下次启动也会清掉上次异常退出留下的文件。

#### 命令行工具

- `modules-dev-create`：在远程组件项目中创建新的组件目录结构和文档模板
- `modules-dev-libs-init`：为前端库项目初始化示例开发环境

#### 环境变量配置

| 变量名 | 说明 | 默认值 |
|--------|------|--------|
| MODULES_DEV_BASE_DIR | 组件基础目录 | ./src/components |
| MODULES_DEV_ALIAS_NAME | 组件别名 | @components |
| MODULES_DEV_STATIC_BASE_URL | 静态资源基础路径 | /ui_components |
| MODULES_DEV_PUBLIC_URL | 公共 URL | 自动生成 |
| CURRENT_VERSION | 当前版本 | 从 package.json 读取 |
| OPEN_CURRENT_VERSION | 是否在 URL 中显示版本号 | true |
| REMOTE_ONLY | 为 `true` 时按远程组件精简产物构建：入口替换为内置 `lib/remote-entry.js`（不挂载文档站），且不产出 `index.html` | 未设置（全量产物） |

> 精简产物用于 npm 发布后的远程加载与在线示例渲染；完整文档站产物不要设置 `REMOTE_ONLY`。



### 示例

#### 示例代码

- 基础用法
- 展示 createEntry 的基本使用方式，包装业务组件并集成开发环境功能
- _ModulesDev(@kne/modules-dev)[import * as _ModulesDev from "@kne/modules-dev"],remoteLoader(@kne/remote-loader),antd(antd)

```jsx
const { createEntry, ExampleRoutes } = _ModulesDev;
const { createWithRemoteLoader, getPublicPath } = remoteLoader;
const { Card, Typography, Space } = antd;
const { useState } = React;

const BaseExample = createWithRemoteLoader({
  modules: ['components-core:Global@PureGlobal', 'components-core:InfoPage']
})(({ remoteModules }) => {
  const [PureGlobal, InfoPage] = remoteModules;
  const [wrapped, setWrapped] = useState(true);

  const MockComponent = () => (
    <Card title="业务组件" style={{ maxWidth: 400 }}>
      <Typography.Paragraph>这是一个模拟的业务组件内容</Typography.Paragraph>
    </Card>
  );

  const WrappedComponent = createEntry(MockComponent);

  return (
    <PureGlobal preset={{
      ajax: async api => {
        return { data: { code: 0, data: api.loader() } };
      },
      apis: {
        example: {
          staticUrl: getPublicPath('modules-dev') || window.PUBLIC_URL,
          getUrl: {
            loader: async ({ params }) => {
              return 'mock-data';
            }
          }
        }
      }
    }}>
      <InfoPage>
        <InfoPage.Part title="基础用法">
          <Space direction="vertical" size="large" style={{ width: '100%' }}>
            <Typography.Title level={3}>createEntry 高阶组件</Typography.Title>
            <Typography.Paragraph>
              createEntry 是一个高阶组件工厂函数，用于包装业务组件，
              集成开发环境的文档预览功能。当存在组件 README 数据时，
              会自动显示组件导航和示例页面。
            </Typography.Paragraph>
            <Card title="控制面板">
              <Space>
                <Typography.Text>启用包装:</Typography.Text>
                <Typography.Switch checked={wrapped} onChange={setWrapped} />
              </Space>
            </Card>
            <div style={{ padding: 20, background: '#f5f5f5', borderRadius: 8 }}>
              {wrapped ? <WrappedComponent /> : <MockComponent />}
            </div>
          </Space>
        </InfoPage.Part>
      </InfoPage>
    </PureGlobal>
  );
});

render(<BaseExample />);

```

- FontList 图标列表
- 使用 FontList 组件展示和预览图标字体
- _ModulesDev(@kne/modules-dev)[import * as _ModulesDev from "@kne/modules-dev"],remoteLoader(@kne/remote-loader),antd(antd)

```jsx
const { FontList } = _ModulesDev;
const { createWithRemoteLoader, getPublicPath } = remoteLoader;
const { Space, Typography, Card } = antd;

const FontListExample = createWithRemoteLoader({
  modules: ['components-core:Global@PureGlobal', 'components-core:InfoPage']
})(({ remoteModules }) => {
  const [PureGlobal, InfoPage] = remoteModules;

  return (
    <PureGlobal preset={{
      ajax: async api => {
        return { data: { code: 0, data: api.loader() } };
      },
      apis: {
        example: {
          staticUrl: getPublicPath('modules-dev') || window.PUBLIC_URL,
          getUrl: {
            loader: async ({ params }) => {
              return {
                'kne-font': {
                  glyphs: [
                    { font_class: 'icon-home' },
                    { font_class: 'icon-user' },
                    { font_class: 'icon-setting' },
                    { font_class: 'icon-delete' },
                    { font_class: 'icon-edit' },
                    { font_class: 'icon-add' }
                  ]
                },
                'kne-font-colorful': {
                  glyphs: [
                    { font_class: 'icon-star' },
                    { font_class: 'icon-heart' },
                    { font_class: 'icon-check' }
                  ]
                }
              };
            }
          }
        }
      }
    }}>
      <InfoPage>
        <InfoPage.Part title="FontList 图标列表">
          <Space direction="vertical" size="large" style={{ width: '100%' }}>
            <Typography.Title level={3}>图标字体预览组件</Typography.Title>
            <Typography.Paragraph>
              FontList 组件用于展示和预览图标字体，支持调整图标大小，
              点击图标名称可以复制使用代码。
            </Typography.Paragraph>
            <Card title="示例展示">
              <FontList fonts={{
                'kne-font': {
                  glyphs: [
                    { font_class: 'icon-home' },
                    { font_class: 'icon-user' },
                    { font_class: 'icon-setting' },
                    { font_class: 'icon-delete' },
                    { font_class: 'icon-edit' },
                    { font_class: 'icon-add' }
                  ]
                },
                'kne-font-colorful': {
                  glyphs: [
                    { font_class: 'icon-star' },
                    { font_class: 'icon-heart' },
                    { font_class: 'icon-check' }
                  ]
                }
              }} />
            </Card>
          </Space>
        </InfoPage.Part>
      </InfoPage>
    </PureGlobal>
  );
});

render(<FontListExample />);

```

- Highlight 代码高亮
- 使用 Highlight 组件实现代码语法高亮显示
- _ModulesDev(@kne/modules-dev)[import * as _ModulesDev from "@kne/modules-dev"],antd(antd)

```jsx
const { Highlight } = _ModulesDev;
const { Space, Typography, Card, Input } = antd;
const { useState } = React;

const codeTemplate = &#96;import React from 'react';

function App() {
  return (
    <div className="app">
      <h1>Hello World</h1>
      <p>Welcome to React</p>
    </div>
  );
}

export default App;&#96;;

const HighlightExample = () => {
  const [code, setCode] = useState(codeTemplate);

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Typography.Title level={3}>Highlight 代码高亮组件</Typography.Title>
      <Typography.Paragraph>
        Highlight 组件基于 highlight.js 实现，支持多种编程语言的语法高亮显示。
      </Typography.Paragraph>
      <Card title="代码输入">
        <Input.TextArea
          value={code}
          onChange={(e) => setCode(e.target.value)}
          rows={8}
          placeholder="输入要高亮的代码"
        />
      </Card>
      <Card title="高亮效果">
        <Highlight html={&#96;<pre><code class="language-javascript hljs">${escapeHtml(code)}</code></pre>&#96;} />
      </Card>
    </Space>
  );
};

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

render(<HighlightExample />);

```

### API

```js
const {CracoRemoteComponentsPlugin, CracoLibsExamplePlugin, env} = require('@kne/modules-dev');
```

#### CracoRemoteComponentsPlugin

用于远程组件项目的 Craco 插件，自动配置文档解析、模块联邦和 CSS Modules 支持。生产构建会关闭 webpack `concatenateModules`（scope hoisting），避免 Module Federation 与 ESM babel helpers / locale 拼进同一作用域时出现 `Cannot access ... before initialization`。开发态 `start` 不受影响。

CSS Modules 类名从 2.4.21 起会对「内层 getLocalIdent（含 CRA 内部哈希）与追加的版本哈希」拼成的**完整最终类名**做安全编码：`+` 换成 `-`、`/` 换成 `_`、去掉 `=`。这是为了避免 `postcss-selector-parser@7.2.0` 对 css-loader 已转义的 `+` 等字符再次转义（例如 `k\+uRt` 变成 `k\\\+uRt`），导致 CSS 选择器与 JS 导出名不一致、样式失效。只改版本哈希不够，CRA 内部哈希里的 `+`（如 `k+uRt`）也必须处理。

这会改变含上述字符的生成类名（如 `style_container__k+uRt__uQvZP` 变为 `style_container__k-uRt__uQvZP`），属于破坏性变更：升级本包后须**重新构建并用同一构建的 JS 与 CSS 成套发布**，不能与旧产物混用。导出 key（本地名，如 `container`、`is-mobile`）不变，本地名中已有的连字符也不会被改写。若本地名本身含 `+`、`/` 或 `=`（非标准写法），会被同样替换，可能与原本就带 `-`/`_` 的本地名在类名上接近，实际项目中此类本地名很少见。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| middleware | 中间件配置 | object | undefined |
| reactCompiler | React Compiler 开关，默认关闭；业务项目零额外安装、React 18/19 自动适配 | boolean / object | false |

#### reactCompiler（仅 CracoRemoteComponentsPlugin）

默认关闭，不配置时构建行为与旧版本完全一致。React Compiler 由构建链路执行：`@kne/react-scripts` 应用源码走 SWC 时写入 `jsc.transform.reactCompiler`；旧版 Babel 链路仍注入 `babel-plugin-react-compiler@1.0.0`。`react-compiler-runtime@1.0.0` 已作为 `@kne/modules-dev` 的固定版本依赖内置，**业务项目不需要安装、升级或声明任何额外包**，也不需要区分自己用的是 React 18 还是 19。

在 `craco.config.js` 里显式加一个字段即可开启：

```js
const {CracoRemoteComponentsPlugin} = require("@kne/modules-dev");

module.exports = {
    plugins: [{
        plugin: CracoRemoteComponentsPlugin,
        options: {reactCompiler: true}
    }]
};
```

也支持写在配置顶层（`module.exports = { reactCompiler: true, plugins: [...] }`），两种写法等价，插件 options 优先。

###### React 18 / 19 的兼容方式

编译器默认以 `target: '18'` 生成对 `react-compiler-runtime` 的引用，这份 runtime 由 modules-dev 提供，并通过追加 `resolve.modules` 让业务项目无需安装也能解析到（不用 `resolve.alias`，以保留产物里的原始包名给模块联邦做 shared 匹配）。它在 React 19 下会自动委托给 `React.__COMPILER_RUNTIME.c`（即 React 19 原生的 `useMemoCache`，与官方 `react/compiler-runtime` 等价），在 React 17/18 下回退到 `React.useMemo`，因此对宿主 React 主版本不敏感，很适合发 CDN 的 remote 产物。

如果明确希望走 React 19 内置的 `react/compiler-runtime`（要求业务项目的 react 提供该子路径），可显式设置 `target: '19'`；缺失时会给出明确报错并提示去掉该配置。

传对象可覆盖编译器选项。SWC 链路透传给 `jsc.transform.reactCompiler`，旧 Babel 链路透传给 `babel-plugin-react-compiler`：

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| target | 最低 React 版本，取值 17 / 18 / 19；设为 19 时改用 react 内置 runtime | string | `18`（统一使用自带 runtime） |
| compilationMode | 设为 `annotation` 时只编译带 `"use memo"` 的组件 | string | 编译器默认 |
| panicThreshold | 违反 Rules of React 时的处理方式 | string | `none`（跳过问题组件，不阻断构建） |
| plugin | 自定义 Babel 编译器插件模块名或路径；仅旧 Babel 链路可用 | string | `babel-plugin-react-compiler`（内置） |
| 其它 | 任意 React Compiler 配置，如 `sources`、`gating` | - | - |

默认插件强制使用 modules-dev 内置的 1.0.0，业务项目里残留的旧版或 beta 编译器不会生效，保证各 remote 产物一致；只有显式设置 `plugin` 才改用业务项目自己提供的编译器（这种情况下才需要业务项目自行安装）。

开启后 modules-dev 会做这些事：定位 app 源码编译规则（优先 SWC 的 `jsc.transform.react`，否则回退旧 Babel 的 `babel-preset-react-app`），写入编译器配置且不影响 node_modules 规则；Babel 链路还会按编译配置更新 `cacheIdentifier`；把自带 runtime 所在的 `node_modules` 追加到 `resolve.modules` 末尾；把 `react-compiler-runtime`（或显式 target 19 时的 `react/compiler-runtime`）加入模块联邦 shared 单例；包装并保留业务方原有的 MF `middleware`。

验证方式：React DevTools 里组件出现 `Memo ✨` 徽标；构建产物能搜到 `compiler-runtime`；首次开启若产物没变化，停服务清项目根 `.cache` 后重启（升级编译器插件后同样建议清一次）。按既有经验，宿主加载的 remote 需要用带此开关的 modules-dev 版本一起重建发版，再改宿主 `defaultVersion`；只升级宿主不会让旧 CDN 产物受益。

关闭只需删掉 `reactCompiler` 或置为 `false`。组件库示例项目（CracoLibsExamplePlugin）暂不覆盖此开关。

#### CracoLibsExamplePlugin

用于组件库示例项目的 Craco 插件，自动配置文档解析、版本管理和模块联邦支持。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| middleware | 中间件配置 | object | undefined |

#### env

环境变量配置对象，提供项目构建所需的各种路径和配置信息。

| 属性名 | 说明 | 类型 |
|-----|----|----|
| appDir | 应用根目录 | string |
| manifestPath | manifest 文件路径 | string |
| staticBaseUrl | 静态资源基础 URL | string |
| moduleBasePath | 组件基础路径 | string |
| moduleBaseDir | 组件基础目录（绝对路径） | string |
| moduleAliasName | 组件别名名称 | string |
| templateDir | 模板目录 | string |
| templateLibsExampleDir | 组件库示例模板目录 | string |
| componentsName | 组件名称 | string |
| openComponentsVersion | 是否在 URL 中显示版本号 | boolean |
| componentsVersion | 组件版本号 | string |
| publicUrl | 公共 URL | string |

#### buildComponentDocs

生成各组件 README，并将完整文档写入项目根 `docs/{PascalName}.md`（文件名强制大驼峰，如 `button-group` → `ButtonGroup.md`）；根 README 的 `<!--START_SECTION:DOC_MD-->` 段只写入组件目录表（名称 + 简介 + 相对链接）。production 构建时另生成**完整聚合** `build/README.md`（含全部组件文档，与根目录 README 无关）；`docs/` 不进入 `build/`。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| moduleBaseDir | 组件目录 | string | `env.moduleBaseDir` |
| rootReadme | 根 README 路径 | string | `{appDir}/README.md` |
| docsDir | 文档输出目录 | string | `{appDir}/docs`（libs-example 为 `../docs`） |
| getModuleList | 自定义模块列表加载 | function | 内置 `getModuleList` |

```js
const { buildComponentDocs } = require('@kne/modules-dev');
await buildComponentDocs();
// 或 CLI：modules-dev-build-docs / npm run build:docs
```

```js
import createEntry from '@kne/modules-dev/dist/create-entry';

const Entry = createEntry(children);
```

#### createEntry

高阶组件工厂函数，用于包装业务组件，集成开发环境的文档预览功能。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| children | 要包装的业务组件 | ReactComponent | - |
| preset | 全局预设配置 | object | - |
| projectName | 项目名称 | string | - |
| themeToken | 主题配置 | object | - |
| pageProps | 页面属性 | object | - |
| baseUrl | 基础路径 | string | '' |

`createEntry(WrappedComponents, options)` 的第二个参数：

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| paths | 追加到「首页」「组件」之后的导航项 `[{ key, path, title, component }]`；`path` 相对 baseUrl（如 `/modules-dev-apis`），`component` 作为该路径的页面渲染，接收与业务组件相同的 props | array | [] |
| apiDoc | 开发导航的接口文档。默认嗅探 `/open-api.json`，只有拿到 OpenAPI 文档才显示「接口」；拿不到则不显示。`false` 关闭；字符串或 `{ url }` 指定文档地址。`paths` 已包含 `key: 'apis'` 或 `/modules-dev-apis` 时不追加内置页 | boolean \| string \| object | true |

开发导航在「接口」后固定追加「终端」（`/modules-dev-terminal`）。接口因嗅探失败而隐藏时，终端仍排在「组件」后面。编译失败或出现未捕获错误时，开发服务不再弹出挡住整页的错误层；顶部会出现一条错误提示，点击后进入终端。业务页面渲染失败时只替换业务内容，组件、接口和终端仍可打开。页面按 `@kne/react-scripts` 终端分区：顶栏显示编译状态，左侧是主 `--cmd`，右侧是 Errors、Warnings、其余命令和浏览器日志；有 `[HPM]` 或 `Proxy error:` 日志时，Proxy 排在 Frontend 下面。顶栏显示当前项目目录，并按开发服务终端显示 `Local` 与 `Network` 地址；编译状态右侧显示上次编译耗时和完成时间。Local 行右侧的「安装 MCP」会弹出安装指引：先给出当前页的绝对地址 `{origin}/modules-dev-mcp`，有局域网地址时再给出 `Network` 的 `{networkUrl}/modules-dev-mcp`，MCP server 名为 `modules-dev-<项目名>`，再按 Cursor、WorkBuddy、Claude、VS Code、Codex 等客户端给出不含令牌的配置，并附示例提问。该页和下面的日志接口只在 `craco start` 开发态提供。

```js
// bootstrap.js 开发分支：默认在检测到 OpenAPI 文档后显示「接口」
import('@kne/modules-dev/dist/create-entry.modern').then(module => {
  const Entry = module.default(App);
});
```

内置接口页用宿主 preset 的 `components-thirdparty` 默认版本加载 `PostCat@OpenApiView`，不要再固定旧版本。

#### 开发日志与 MCP

`CracoRemoteComponentsPlugin` 在开发服务上收集浏览器 console / 未捕获异常、`--cmd` 后端输出和编译错误警告。缓存默认 5000 条，超出后丢掉最旧记录。操作日志和请求日志的详情缓存在开发服务关闭前清理。浏览器挂钩会先调用原来的 `console` 方法，DevTools 仍显示原文。前端错误和警告会保留堆栈：参数里的 `Error` 用它自己的 `stack`，否则补上这次 console 调用的调用栈。未捕获异常优先记 `event.error.stack`。终端页默认只显示首行，堆栈与浏览器一样收起，点击后再展开。

| 地址 | 说明 |
|-----|----|
| `POST /modules-dev-logs` | 浏览器采集脚本上报前端日志；`source` 为 `action` 时记为操作日志，为 `request` 时记为请求日志。正文为 `{"switches":{"action":true}}` 时改为更新日志开关 |
| `GET /modules-dev-logs` | 终端页查询缓存，支持 `since`、`until`、`source`、`level`、`clientId`、`windowId`、`limit`。`switches=1` 时只返回操作日志和请求日志的开关状态。`detail=<id>` 时返回对应请求缓存文件的内容。响应同时带当前 `--cmd` 列表、局域网 `networkUrl`、项目目录 `projectDir`，以及上次编译的 `lastCompile`（`endedAt`、`durationMs`）和当前编译进度 `compileProgress`（`running`、`ratio`、`detail`）；`hidden` 命令的日志仍可查询，但不出现在终端面板 |
| `/modules-dev-mcp` | Streamable HTTP MCP，由 `@modelcontextprotocol/server` 与 `@modelcontextprotocol/node` 提供 |

MCP 工具：

| 工具 | 说明 |
|-----|----|
| `get_logs` | 按时间查询仍留在缓存中的日志。`since` / `until` 接受 ISO 时间或毫秒时间戳，闭区间；只传 `since` 查到现在，只传 `until` 查到该时刻。可再叠加 `source`（`frontend` / `backend` / `compiler` / `action` / `request`）、`level`、`clientId`、`windowId`、`limit`。前端、操作和请求日志都带 `clientId`（同一浏览器相同，存 `localStorage`）和 `windowId`（同一标签页相同，存 `sessionStorage`），用同一个 `windowId` 查询即可把三类日志对应起来。`dedupe: true` 时，`source`、`level`、`command`、`message`、`clientId`、`windowId` 都相同的日志只保留时间最新的一条，然后再应用 `limit`。结果按时间升序 |
| `watch_logs` | 保持 SSE 流，持续输出之后新产生的日志，直到客户端取消。可用 `source`、`level`、`clientId`、`windowId` 过滤 |

`get_logs` 示例：`{"since":"2026-12-23T08:00:00.000Z","until":"2026-12-23T08:10:00.000Z","source":"frontend","level":"error","dedupe":true}`。已被挤出 5000 条缓存的记录查不到。后端与编译日志需要 `@kne/react-scripts` 把 `--cmd` 输出和 webpack 诊断送到同进程日志桥；未使用 `--cmd` 时后端区为空。

#### createEntry.ExampleRoutes

示例路由组件，用于渲染组件示例页面。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| readme | 组件 README 数据 | object | - |
| paths | 路径配置列表 `[{ key, path, title, element }]`；`key` 为 `components` 的项挂组件示例，其余带 `element` 的项在该路径下渲染 `element` | array | - |
| preset | 全局预设配置 | object | - |
| themeToken | 主题配置 | object | - |
| baseUrl | 基础路径 | string | '' |
| projectName | 项目名称 | string | - |
| pageProps | 页面属性 | object | - |
| children | 子路由内容 | ReactNode | - |

#### createEntry.Example

单个组件示例展示组件。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| baseUrl | 基础路径 | string | - |
| readme | 组件 README 数据 | object | - |
| pageProps | 页面属性 | object | - |

#### createEntry.ExamplePage

示例页面组件，用于展示组件文档和代码示例。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| data | 组件数据 | object | - |
| current | 当前组件 ID | string | - |
| items | 组件列表 | array | - |
| pageProps | 页面属性 | object | - |

#### createEntry.ExampleContent

示例内容组件，渲染组件的描述、概述、代码示例和 API 文档。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| data | 组件数据 | object | - |

```js
import {ExampleDriverContext} from '@kne/modules-dev/dist/index';
```

#### ExampleDriverContext

示例 `contextComponent` 包装器（`GlobalProvider` + `MemoryRouter`）。响应式上下文由 `@kne/example-driver` LiveCode 内注入，无需在此层再包 `ResponsiveProvider`。

```js
import {FontList} from '@kne/modules-dev/dist/index';
```

#### FontList

图标字体列表展示组件，用于预览和复制图标代码。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| fonts | 图标字体数据 | object | - |

```js
import {Example} from '@kne/modules-dev/dist/index';
```

#### Example

组件示例展示组件（别名，同 createEntry.Example）。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| baseUrl | 基础路径 | string | - |
| readme | 组件 README 数据 | object | - |
| pageProps | 页面属性 | object | - |

```js
import {ExamplePage} from '@kne/modules-dev/dist/index';
```

#### ExamplePage

示例页面组件（别名，同 createEntry.ExamplePage）。

| 属性名 | 说明 | 类型 | 默认值 |
|-----|----|----|-----|
| data | 组件数据 | object | - |
| current | 当前组件 ID | string | - |
| items | 组件列表 | array | - |
| pageProps | 页面属性 | object | - |
