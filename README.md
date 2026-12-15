# Era2048 — 时空折叠

创意 2048：底部新块左右移动、松手向上冲；相邻同数自动融合；氛围随时代变化。

支持 **网页版** 与 **安卓版**（Capacitor）。

## 网页版

本地开发：

```bash
npm install
npm run dev
```

生产构建：

```bash
npm run build
npm run preview
```

推送到 `main` 后，GitHub Actions 会自动部署到 **GitHub Pages**。

仓库 Settings → Pages → Source 选 **GitHub Actions**。

## 安卓版

基于 Capacitor，把同一套网页包进原生 WebView。

### 本机（推荐 Android Studio）

1. 安装 [Android Studio](https://developer.android.com/studio) 与 JDK 17+
2. 构建并同步：

```bash
npm install
npm run android:sync
npm run android:open
```

3. 在 Android Studio 里 Run / Build → Generate Signed Bundle / APK

### CI 产物

推送到 `main` 时，`Build Android APK` 工作流会上传 **debug APK**（Actions → Artifacts）。

## 操作

- 底部新块：左右拖动换列，松手或上滑发射
- 键盘：← → 平移，↑ / 空格向上
- 相邻相同数字自动融合（含三个连着 → ×4）
- 每局一次「回溯」

棋盘为 **8×8**，全屏铺满。

## 技术栈

- Vite + TypeScript
- Capacitor 7（Android）
- GitHub Pages + Actions
