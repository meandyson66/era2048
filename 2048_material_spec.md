# 材质进化 2048

参考图：`material_ref.webp`（4×4）  
配置：`2048_material_config.json`

## 映射

| 值 | 材质 | 时代 |
|---:|------|------|
| 2 | 嫩松木 | 木头 |
| 4 | 橡木 | 木头 |
| 8 | 樱桃木 | 木头 |
| 16 | 黑胡桃木 | 木头 |
| 32 | 青石 | 石头 |
| 64 | 花岗岩 | 石头 |
| 128 | 黑曜石 | 石头 |
| 256 | 黄铜 | 金属 |
| 512 | 精钢 | 金属 |
| 1024 | 翡翠 | 金属 |
| 2048 | 白钻 | 钻石 |
| 4096 | 蓝宝石 | 钻石 |
| 8192 | 红宝石 | 钻石 |
| 16384 | 黄钻 | 钻石 |
| 32768 | 海蓝宝 | 钻石 |
| 65536 | 极光彩钻 | 钻石 |

## 纹理优先级

1. 运行时 `setExternalTileTexture` / `setExternalBackgroundTexture`
2. 配置 `texturePath`（默认 `/textures/tiles/{n}.png`，由参考图裁切）
3. OffscreenCanvas 程序化生成（1024 / 2048）

## 命令

```bash
# 从参考图重抠贴图
uv run scripts/extract_material_ref.py

# 本地预览
npm run dev
```
