# Era2048 — 时空折叠

创意 2048：方块合并 + 时代氛围（燧火 → 青铜 → 蒸汽 → 霓虹 → 轨道 → 奇点）。

| 平台 | 说明 |
|------|------|
| **网页版** | GitHub Pages 自动部署 |
| **安卓版** | [Releases 下载 APK](https://github.com/meandyson66/era2048/releases/latest) |

## 在线游玩

推送到 `main` 后约 1～2 分钟可访问：

**https://meandyson66.github.io/era2048/**

（需在仓库 Settings → Pages 选择 **GitHub Actions** 作为源。）

## 安卓下载（推荐）

每次 `main` 构建成功后会更新 **GitHub Releases**：

**https://github.com/meandyson66/era2048/releases/latest**

下载附件 `era2048-android.apk`。若已安装旧版，请先卸载再装，以免仍是旧包。手机需允许「未知来源」。

## 静态网页包

可把打包后的静态文件放到任意网站空间，别人点开链接就能玩：

```bash
npm install
npm run build:static
```

输出：

- `release-web/era2048-web/` 文件夹
- `release-web/era2048-web.zip`

GitHub Releases 也会附带 `era2048-web.zip`。

## 本地开发（网页）

```bash
npm install
npm run dev
```

```bash
npm run build
npm run preview
```

## 安卓版

### 环境

- Node.js 22+
- [Android Studio](https://developer.android.com/studio)（SDK + 模拟器或真机）

### 同步并打开工程

```bash
npm install
npm run android:sync
npm run android:open
```

在 Android Studio 中 Run 即可安装到设备。

### 开发者：从 Actions 取构建产物

GitHub → **Actions** → **Build Android APK** → Artifacts → `era2048-debug-apk`  
（一般用户请用上面的 [Releases](https://github.com/meandyson66/era2048/releases/latest)。）

## 操作

- 新方块从**底部升起**
- **左右拖**：换列；**放手 / 上滑**：向上冲并合并
- 键盘：← → 平移，↑ / 空格发射
- 相邻相同数字自动融合（含三连 ×4）
- 每局一次「回溯」

棋盘 **8×8**，顶部精简 HUD，游戏区贴边铺满。
