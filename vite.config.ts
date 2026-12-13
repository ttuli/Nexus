import { defineConfig, loadEnv } from 'vite'
import { resolve } from 'path'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Components from 'unplugin-vue-components/vite'
import electron from 'vite-plugin-electron/simple'
import vue from '@vitejs/plugin-vue'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // 加载 .env 文件中的环境变量
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const rootDir = path.dirname(fileURLToPath(import.meta.url))
  const pkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as { version: string }
  const notesPath = path.join(rootDir, 'release-notes', `${pkg.version}.md`)
  const currentReleaseNotes = existsSync(notesPath) ? readFileSync(notesPath, 'utf8') : ''
  const rawUpdateMode = process.env.UPDATE_MODE || process.env.npm_config_update_mode || 'prompt'
  const buildUpdateMode = rawUpdateMode === 'silent' ? 'silent' : 'prompt'

  return {
    plugins: [
      vue(),
      Components({
      }),
      electron({
        main: {
          // Shortcut of `build.lib.entry`.
          entry: 'electron/main.ts',
          vite: {
            build: {
              rollupOptions: {
                // db.worker.ts 需要作为独立产物打包，Worker 构造函数依赖 db.worker.js
                input: {
                  main: 'electron/main.ts',
                  'db.worker': 'electron/db/db.worker.ts',
                },
                // electron-updater 运行时按平台动态 require 各 Updater 实现，保持外部依赖，
                // 由 electron-builder 随 dependencies 一起打进安装包。
                // 只有这里列出的包会在运行时从 node_modules 加载，必须放在 package.json 的 dependencies；
                // 其余依赖已被打进 dist / dist-electron，一律放 devDependencies，
                // 否则 electron-builder 会把整个包再复制一份进安装包（element-plus 一个就 35 MB）
                external: ['dotenv', 'better-sqlite3-multiple-ciphers', 'electron-updater'],
              },
            },
            resolve: {
              alias: {
                '@': fileURLToPath(new URL('.', import.meta.url)),
                '@shared': fileURLToPath(new URL('./share', import.meta.url)),
              }
            },
            // 将所有 VITE_ 环境变量以及当前版本更新说明注入到主进程代码中（构建时替换）
            define: {
              ...Object.fromEntries(
                Object.entries(env).map(([key, val]) => [`process.env.${key}`, JSON.stringify(val)])
              ),
              __APP_RELEASE_NOTES__: JSON.stringify(currentReleaseNotes),
              __APP_BUILD_UPDATE_MODE__: JSON.stringify(buildUpdateMode),
            },
          },
        },
        preload: {
          // Shortcut of `build.rollupOptions.input`.
          // Preload scripts may contain Web assets, so use the `build.rollupOptions.input` instead `build.lib.entry`.
          input: path.join(path.dirname(fileURLToPath(import.meta.url)), 'electron/preload.ts'),
          vite: {
            resolve: {
              alias: {
                '@': fileURLToPath(new URL('.', import.meta.url)),
                '@shared': fileURLToPath(new URL('./share', import.meta.url)),
              }
            }
          }
        },
        // Ployfill the Electron and Node.js API for Renderer process.
        // If you want use Node.js in Renderer process, the `nodeIntegration` needs to be enabled in the Main process.
        // See 👉 https://github.com/electron-vite/vite-plugin-electron-renderer
        renderer: process.env.NODE_ENV === 'test'
          // https://github.com/electron-vite/vite-plugin-electron-renderer/issues/78#issuecomment-2053600808
          ? undefined
          : {},
      }),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('.', import.meta.url)),
        '@shared': fileURLToPath(new URL('./share', import.meta.url)),
        __dirname: path.resolve(__dirname, '.'),
      }
    },
    build: {
      rollupOptions: {
        // 多页入口：PhotoViewer 独立打包，不引入主 SPA 的 Element Plus / Pinia / Vue Router 与业务 Store
        input: {
          index: resolve(rootDir, 'index.html'),
          photoViewer: resolve(rootDir, 'photo-viewer.html'),
        },
      },
    },
    css: {
      preprocessorOptions: {
        scss: {
          api: 'modern-compiler', // or 'modern'
          additionalData: `@use "@/src/style/_variables.scss" as *; @use "@/src/style/_mixins.scss" as *;`,
        },
      },
    },
  }
})
