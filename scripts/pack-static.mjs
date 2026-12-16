import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = process.cwd()
const dist = join(root, 'dist')
const outDir = join(root, 'release-web')
const packDir = join(outDir, 'era2048-web')
const zipPath = join(outDir, 'era2048-web.zip')

if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/index.html missing — run vite build first')
  process.exit(1)
}

rmSync(outDir, { recursive: true, force: true })
mkdirSync(packDir, { recursive: true })
cpSync(dist, packDir, { recursive: true })

writeFileSync(
  join(packDir, '部署说明.txt'),
  [
    'Era2048 静态网页包',
    '',
    '把本文件夹里的全部文件上传到任意静态网站空间即可。',
    '入口文件是 index.html，别人用浏览器打开链接就能玩。',
    '',
    '注意：',
    '1. 不要改文件名和相对路径',
    '2. 网站需要能访问同目录下的 assets / textures / splash',
    '3. 直接双击本地 index.html 通常打不开（浏览器限制 ES 模块），请用网站链接或本地静态服务器',
    '',
  ].join('\n'),
  'utf8',
)

const zip =
  process.platform === 'win32'
    ? spawnSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `Compress-Archive -Path '${packDir.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`,
        ],
        { stdio: 'inherit' },
      )
    : spawnSync('zip', ['-r', '-q', zipPath, '.'], {
        cwd: packDir,
        stdio: 'inherit',
      })

if (zip.status !== 0) {
  console.error('zip failed')
  process.exit(zip.status ?? 1)
}

console.log(`static folder: ${packDir}`)
console.log(`zip: ${zipPath}`)
