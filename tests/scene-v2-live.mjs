import { mkdir, writeFile } from "node:fs/promises";
const cases = [
  [
    "mars",
    "火星科研基地",
    "如何组织科考基地？",
    "起伏荒地、火星山体与陨石坑、带门窗的居住舱和连接结构、太阳能设备区、多部件六轮探测车，强调背景轮廓和空间层次，中央讨论区开放。",
  ],
  [
    "temple",
    "中国古建筑寺庙",
    "如何组织参观和交流？",
    "低多边形中国古建筑寺庙，具有弯曲轮廓的屋顶、柱廊、院落和侧入口、香炉、石板步道，山林背景，避免前墙遮挡讨论区。",
  ],
  [
    "treehouse",
    "热带雨林树屋",
    "如何实现生态交流？",
    "不同高度的热带树林，架高的树屋、连接步道和扶手、地形与低矮植被，有层次的半开放空间，中央人物讨论区仍在平地。",
  ],
  [
    "underwater",
    "海底研究中心",
    "如何支持海洋研究？",
    "海床地形与岩石，带观察窗的圆形研究舱、弯曲连接管道、海洋植物和科考设备，青蓝色空间，背景舱体与侧边管道形成关系。",
  ],
  [
    "rooftop",
    "未来城市天台",
    "如何设计屋顶交流空间？",
    "城市建筑群远景、屋顶边界、非对称的遮阳棚和设备、花池、交流动线，未来风格的屋顶空间，人物桌子区域保持开放。",
  ],
];
await mkdir("artifacts/scene-v2-calibration", { recursive: true });
for (const [key, name, topic, description] of cases.filter(
  (c) => !process.argv[2] || process.argv[2].split(",").includes(c[0]),
)) {
  console.log("Generating", key);
  const start = Date.now();
  try {
    const response = await fetch(
      "http://127.0.0.1:3001/api/v1/ai/scene-compose",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          topic,
          description,
          seed: 20261214,
          requestId: "v2-calibration-" + key,
        }),
        signal: AbortSignal.timeout(120000),
      },
    );
    const data = await response.json();
    await writeFile(
      "artifacts/scene-v2-calibration/" + key + ".json",
      JSON.stringify(data, null, 2),
    );
    console.log(
      JSON.stringify({
        key,
        status: response.status,
        seconds: (Date.now() - start) / 1000,
        title: data.spec?.title,
        quality: data.quality,
        metrics: data.metrics,
        error: data.error,
        warnings: data.warnings?.length,
      }),
    );
    if (!response.ok) process.exitCode = 1;
  } catch (e) {
    console.log(JSON.stringify({ key, error: e.message }));
    process.exitCode = 1;
  }
}
