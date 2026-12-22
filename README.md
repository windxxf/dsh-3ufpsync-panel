# dsh-3ufpsync-panel

简体中文 | [English](README.en.md)

一个 [DeepSeek Harness](https://github.com/deepseek-ai) 侧边栏面板插件，通过 3uTools 的 AirFair 服务同步 FairPlay 授权凭证，并在 iOS 设备上安装重新签名（re-personalized）的 IPA。

移植自 [khanhduytran0/3uFPSync](https://github.com/khanhduytran0/3uFPSync)。

## 功能

- 列出通过 USB 连接的 iOS 设备（基于 `pymobiledevice3`）
- 从插件的 `apps/` 目录选择 IPA 文件
- 执行 FairPlay 同步流程（ATC + AFC + 3uTools 服务器）并安装重新签名后的 IPA
- 在侧边栏面板中实时显示日志

## 安装（通过 npm）

```bash
npm install -g dsh-3ufpsync-panel
```

然后打开 DeepSeek Harness —— 右侧边栏会出现「**3uFPSync 安装**」标签页。首次使用时点击「**完成设置**」创建 Python 虚拟环境并安装依赖。

## 安装（手动）

把本文件夹复制到 `~/.dsh/plugins/dsh-3ufpsync-panel/`，然后重启 DeepSeek Harness。

## 前置要求

- PATH 中有 Python 3.10+
- `pymobiledevice3==11.77.0` 和 `requests==2.34.2`（由「完成设置」自动安装）
- 通过 USB 连接并信任本机的 iOS 设备
- 把你的 `.ipa` 文件放到 `apps/` 目录

## 使用方法

1. 通过 USB 连接 iOS 设备并信任本机。
2. 打开右侧边栏的「**3uFPSync 安装**」标签页。
3. 选择设备，然后选择 IPA 文件。
4. 点击「**同步并安装 IPA**」并查看日志。

> 注意：3uTools 授权服务器（`a2-s.3u.com`）有时会返回 HTTP 504。如果同步因网关超时失败，请稍后重试 —— 参见 [upstream issue #1](https://github.com/khanhduytran0/3uFPSync/issues/1)。

## 自动发布到 npm

当 `main`/`master` 分支上的 `package.json` 发生变化且版本号为新版本时，本仓库会自动发布到 npm：

1. 升级 `package.json` 中的 `version` 并 push。
2. [Publish to npm](.github/workflows/publish.yml) workflow 会与 registry 核对版本、运行语法检查、用 `npm publish --access public` 发布，并创建 `vX.Y.Z` git tag。

配置：在 **Settings → Secrets and variables → Actions** 下添加仓库 secret `NPM_TOKEN`（npm automation token）。

## 许可

MIT —— 基于 khanhduytran0 的 3uFPSync。
