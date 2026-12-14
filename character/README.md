# 院士 A · Three.js 人物动作实验室

## 启动与构建

需要 Node.js 20.19+ 或 22.12+。

```powershell
cd character
npm install
npm run dev
```

访问终端显示的地址，默认 http://127.0.0.1:5173/。

- `npm test`：动作和真实模型测试。
- `npm run build`：TypeScript 检查和生产构建。
- `npm run preview`：预览生产构建。

## 已交付资源

默认人物现为 **Tripo 生成并完成 Mixamo 人形绑定的真实模型**：`public/models/character.glb`，3,922,744 字节，65 根骨骼，包含蒙皮及内嵌贴图。网页不调用 Tripo、不包含账户凭据。

用户原始设定图在 `public/reference/academician.png`。从原图整理的单人 T 姿势参考在 `public/reference/academician-tpose.png`，供 Tripo 图片建模输入。此参考通过 imagegen 根据原图生成，细节与原始设定会有差异。

生成、绑定、导出任务标识保存在 `public/models/tripo-provenance.json`，不保存签名下载链接或密钥。

原程序示例 `public/models/demo-academician.glb` 保留作测试资源，**不是网页默认人物**。`npm run model:demo` 仅重建程序示例，不会覆盖真实模型。

## 动作与骨骼配置

`public/models/character-profile.json` 包含当前模型朝向、放松双臂的初始姿势，以及头颈、右肩、右臂和右前臂的旋转轴和角度。导出的模型正面朝 +X，网页转为 +Z，并将原始 T 姿势双臂下放作为待机姿势。

- 点头约 1.2 秒，轻点两次后复位。
- 举右手约 0.8 秒并保持。为避免大头人物手臂被头部遮挡，使用向侧上方抬手的幅度。
- 复位约 0.5 秒。举手保持中选择点头，会先平滑复位再执行。
- 过渡期间禁用按钮，四元数始终相对保存的初始姿势计算，避免累积漂移。

“骨骼与动作校准”可临时调整关节映射、局部轴和角度，也可显示骨骼、导入和导出 JSON。`rig-config.json` 对应当前真实人物的动作关节配置；默认启动读取完整的 `character-profile.json`。网页导出的配置如需永久生效，可替换完整 profile 的 `joints` 字段。

## 导入其他模型

点击“导入人物 GLB”选择自包含 `.glb`。文件只在浏览器读取，不上传。自动识别常见人形命名；不同模型的朝向、局部轴与零姿势各异，需重新校准。外部导入不会自动应用院士模型专用 profile，也不播放内嵌动画，以免与实时骨骼动作冲突。刷新后恢复默认院士模型。

## 验收与限制

自动测试覆盖 20 轮点头、举手和复位、动作互斥、举手后切换、缺失骨骼、非法配置和真实 Tripo 骨架。浏览器中已检查真实模型显示、抬手保持和点头后复位。

人物外观为 AI 生成，眼镜边缘有不规则细节，手部为简化造型；精细镜头或手指动作需要进一步在 Blender 修模和调整蒙皮。第一版不包含口型、表情或走路。

生产构建 `dist` 可部署到静态服务器；子路径部署用 `npm run build -- --base=/your-path/`。不要直接双击 HTML。Draco 解码器在 `public/draco`，Meshopt 随应用打包。导入模型建议使用 PNG/JPEG 内嵌贴图，暂未配置 KTX2 转码。

开发模式的热更新 WebSocket 如受浏览器环境限制，可手动刷新；不影响生产构建的静态资源加载。Three.js 包体有 Vite 大文件提示，第一版保持单包，后续可按页面需求拆分。
## 学生 B 头部修复（2026-12-11）

当前 `public/models/stu-character-b.glb` 已清除头颈和完整长发上的错误手臂权重。头发为独立棕色材质，避免衣服纹理出现在发丝表面；衣服和脸部保留原贴图。头发保留几何造型，不再使用原有颜色贴图，因此细微颜色变化减少。三角面数不变（10,840），材质由一个变为两个，常规渲染增加一个绘制调用。

原模型备份：`backups/student-b-before-head-fix-20261211/stu-character-b.glb`。修复统计见 `reports/student-b-skin-fix.json` 和 `reports/student-b-hair-fix.json`。运行 `npm test` 会检查头部和长发在双臂动作下稳定、点头正常及 20 轮动作准确复位。
