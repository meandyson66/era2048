# 外部贴图替换

把 PNG 放到对应路径即可覆盖程序化纹理（无需改代码）：

- 方块：`tiles/2.png` … `tiles/65536.png`
- 背景：`backgrounds/wood.png` / `stone.png` / `metal.png` / `diamond.png`

也可用 API：

```ts
import { setExternalTileTexture, setExternalBackgroundTexture } from './materials'
setExternalTileTexture(2048, '/textures/tiles/2048.png')
setExternalBackgroundTexture('diamond', '/textures/backgrounds/diamond.png')
```
