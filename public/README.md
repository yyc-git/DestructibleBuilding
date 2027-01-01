# public/ 素材说明

| 文件 | 来源 | 许可 |
| --- | --- | --- |
| `*.jpg`（16 张材质 + `ash.jpg`） | `tools/gen-textures.py` 程序化生成（固定种子） | 本项目 MIT |
| `neon-*.webp`（3 张）、`tokyo-*.webp`（3 张） | 同上，程序化生成的招牌图集 | 本项目 MIT |
| `rubble.glb` | 本项目自研碎块池模型 | 本项目 MIT |
| `mmd/Baixi/女仆白希安全裤.pmx` + `data/*` | MMD 社区模型（版权归原作者，见 PMX 内 comment） | 仅技术演示用，版权归原作者；商用请替换 |
| `mods/*/mod.json` | 本项目粒子/技能配置 | 本项目 MIT |

重新生成贴图：`npm run gen:textures`（需要 Python 3 + Pillow + numpy）。
