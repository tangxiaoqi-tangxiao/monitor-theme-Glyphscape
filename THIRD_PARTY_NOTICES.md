# 第三方内容

| 内容 | 位置 | 许可 |
|---|---|---|
| [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)，早期版式与图表基础 | `src/` | MIT © 2026 stqfdyr |
| [Komari](https://github.com/komari-monitor/komari) 与 [komari-web](https://github.com/komari-monitor/komari-web) 的公开 API、主题清单与地区/货币处理参考 | `src/lib/`, `scripts/`, `komari-theme.json` | MIT |
| [ascii-pond](https://github.com/stqfdyr/ascii-pond)，原样内置 | `src/vendor/ascii-pond/` | MIT © 2026 stqfdyr |
| [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)，内置，`scene.js` 有几处改动（见该目录的 README） | `src/vendor/ascii-ghost/` | MIT © 2026 Ethan2258 |
| [monitor-probe/themes](https://github.com/monitor-probe/themes) 的预览用假服务思路，改为在浏览器内模拟 Komari 公开接口，仅本地演示用，不进产物 | `mock/` | MIT © 2026 stqfdyr |
| Natural Earth 1:110m 陆地（经 world-atlas，ISC） | `src/lib/land.ts` | 公有领域 |
| Geist Mono 字体（经 @fontsource-variable/geist-mono） | 产物 `assets/`，许可见 `GEIST-MONO-LICENSE.txt` | SIL OFL 1.1 |
| country-flag-icons | 产物 `assets/*.svg` | MIT |
| simple-icons（发行版图标，商标归各自所有者） | 打包进脚本 | CC0 1.0 |
| React、React DOM、Tailwind CSS、clsx | 打包进脚本 | MIT |

配色参考了 [akanotanin](https://github.com/akanotanin) 的 rakugaki 主题的思路（纸色、墨色、赤陶色，海蓝与沙色的地球），未使用其代码。

汇率在访客浏览器里运行时获取，来自 [fawazahmed0/exchange-api](https://github.com/fawazahmed0/exchange-api)（CC0）与 [Frankfurter](https://frankfurter.dev)（欧洲央行参考汇率），不随主题分发。
