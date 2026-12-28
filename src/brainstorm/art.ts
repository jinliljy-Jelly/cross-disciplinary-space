import type { Inspiration } from "./content";

const ink = "#413f39", brick = "#b65b40", sage = "#728b7c", blue = "#537889";
const sand = "#ce9857", paper = "#fcf6e8";
const tau = Math.PI * 2;
type Shape = Path2D | string;

function ellipse(x: number, y: number, rx: number, ry = rx) {
  const p = new Path2D();
  p.ellipse(x, y, rx, ry, 0, 0, tau);
  return p;
}

// Each drawing uses the same drafting scale. Seed the paper, ink and wash so
// returning to an idea always gives it the same edges and pencil marks.
function sketchbook(ctx: CanvasRenderingContext2D, key: string, cyanotype: boolean) {
  let seed = 7;
  for (const ch of key) seed = Math.imul(seed, 31) + ch.charCodeAt(0);
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const pen = cyanotype ? "#f2f6df" : ink;
  const path = (s: Shape) => typeof s === "string" ? new Path2D(s) : s;
  ctx.lineJoin = ctx.lineCap = "round";

  function fill(s: Shape, color: string | CanvasGradient) {
    ctx.fillStyle = color;
    ctx.fill(path(s));
  }
  function draw(s: Shape, w = 2.6, color = pen, background?: string | CanvasGradient) {
    const p = path(s);
    if (background) fill(p, background);
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.stroke(p);
    if (w > 1.6) {
      ctx.save();
      ctx.translate(random() * 4 - 2, random() * 4 - 2);
      ctx.rotate((random() - 0.5) * 0.009);
      ctx.lineWidth = 1;
      ctx.globalAlpha *= 0.48;
      ctx.stroke(p);
      ctx.restore();
    }
  }
  function hatch(s: Shape, color = pen + "88", gap = 7) {
    ctx.save();
    ctx.clip(path(s));
    const lines = new Path2D();
    for (let x = -260; x < 650; x += gap + random() * 2) {
      lines.moveTo(x, 430);
      lines.lineTo(x + 245 + random() * 8, 0);
    }
    draw(lines, 1.3, color);
    ctx.restore();
  }
  function wash(s: Shape, color: string, strength = 0.55) {
    const p = path(s);
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.globalAlpha *= strength * (i === 0 ? 0.65 : 0.28);
      if (i) ctx.translate(random() * 15 - 7, random() * 10 - 5);
      fill(p, color);
      ctx.restore();
    }
    draw(p, 1.4, pen + "88");
  }
  function sheet(torn: boolean) {
    const cut = new Path2D();
    cut.moveTo(13, 10);
    for (let x = 13; x <= 628; x += 5)
      cut.lineTo(x, 9 + random() * 2 + Math.sin(x / 60) * 2);
    for (let y = 9; y < 420; y += 4)
      cut.lineTo(628 - Math.max(0, y - 370) * (torn ? 1.5 : 0.5) - random() * 4, y);
    for (let x = torn ? 550 : 600; x >= 12; x -= 4)
      cut.lineTo(x, 415 + (random() * 7 + Math.cos(x / 17) * 3) * (torn ? 1.2 : 0.35));
    for (let y = 416; y > 10; y -= 4)
      cut.lineTo(12 + (random() * 10 + Math.sin(y / 34) * 6) * (torn ? 1 : 0.2), y);
    cut.closePath();
    const tint = ctx.createLinearGradient(50, 0, 570, 430);
    tint.addColorStop(0, cyanotype ? "#294956" : "#efe1c9");
    tint.addColorStop(0.58, cyanotype ? "#3f6979" : "#fffbef");
    tint.addColorStop(1, cyanotype ? "#325465" : "#ede0c8");
    draw(cut, 2.5, cyanotype ? "#577b87" : "#fffcf0", tint);
    ctx.clip(cut);

    ctx.fillStyle = pen + "33";
    for (let x = 40; x < 620; x += 20)
      for (let y = 34; y < 410; y += 20) ctx.fillRect(x, y, 1.8, 1.8);
    for (let i = 0; i < 2800; i++) {
      ctx.fillStyle = i % 2 ? "#ffffff28" : "#493c2814";
      ctx.fillRect(random() * 640, random() * 430, 1 + random() * 3, 0.4 + random());
    }
    draw("M25 38h32M42 25v29M585 38h32M600 25v29M25 387h32M42 371v31", 1.4, pen + "90");
  }

  return { ctx, draw, fill, hatch, wash, sheet, pen };
}
type Drawing = ReturnType<typeof sketchbook>;

// A scale figure in elevation. The anchor stays at floor level when seated.
function figure({ ctx, fill, draw }: Drawing, x: number, y: number, height: number,
                shade: string, sitting = false, facing = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing * height / 100, height / 100);
  if (sitting) ctx.translate(0, 26);
  fill(ellipse(1, -91, 7, 9), ink);
  draw("M-9-77 Q-3-85 7-80 L10-47 L-11-46Z", 1.6, ink, shade);
  draw(sitting ? "M-5-49 L19-45 L22-29 H28 M5-73 L15-58 L29-59"
    : "M-6-48 L-7-3 H-2 M5-47 L11-4 H17 M-8-76 L-15-48 M6-72 L18-55", 5.5, ink);
  ctx.restore();
}

function floorPlan(s: Drawing, zones: boolean) {
  const { ctx, draw, fill, pen, hatch } = s;
  ctx.save();
  ctx.translate(310, 214);
  draw("M-267 0H275M0-205V196", 1, pen + "99");
  draw(ellipse(0, 0, 178), 1.4);
  draw(ellipse(0, 0, 162), 5);
  draw(ellipse(0, 0, 93), 1.7);
  const bay = "M-77-132 A153 153 0 0 1 77-132 L50-86 A100 100 0 0 0-50-86Z";
  for (let i = 0; i < 6; i++) {
    const color = [sage, sage, sand, brick, blue, blue][i];
    draw(bay, 3, pen, color + (zones ? "ad" : "39"));
    if (zones) {
      fill(ellipse(0, -124, 10), paper);
      fill(ellipse(0, -124, 5), color);
    } else {
      draw("M-39-119h63v21h-63zM-32-119v21M37-137l19 10-14 25-19-10Z", 1.8);
      draw("M-79-136l34 58m0 0q21-12 45-12v-24", 3.5);
      hatch("M-38-118h23v18h-23Z");
    }
    draw("M0-152v-16M-6-182h12", 4);
    draw(ellipse(0, -56, zones ? 13 : 9), 2, pen, color + "8a");
    ctx.rotate(tau / 6);
  }
  draw(ellipse(0, 0, 41), 3, pen, paper);
  draw(ellipse(0, 0, 34), 1, pen, sand + "4d");
  ctx.restore();
  draw("M84 55v318M71 56h89M71 373h89M79 62l10-12M79 378l10-12", 1.6);
  draw("M538 121V62l-14 39 14-7 14 7-14-39", 2.4, pen, pen);
  draw("M134 337Q207 371 256 288T392 207T550 154l-19-6m19 6-12 14", 3.8, brick);
  if (!zones) draw("M470 344h92M470 337v15M493 342v10M516 337v15M539 342v10M562 337v15", 2.4);
}

function schedule({ draw, fill, ctx }: Drawing) {
  const colors = [sage, brick, blue, sand, ink];
  const activities = [
    [3, 4, 2, 0, 0, 3, 1, 1, 2, 0, 0, 4],
    [3, 2, 2, 4, 4, 1, 0, 0, 2, 0, 3, 4],
    [2, 2, 3, 0, 4, 4, 1, 2, 2, 3, 0, 0],
    [4, 3, 0, 0, 2, 2, 3, 4, 0, 0, 1, 4],
    [2, 3, 4, 2, 1, 0, 0, 3, 1, 4, 0, 4],
    [3, 3, 1, 0, 2, 1, 4, 4, 3, 2, 0, 0],
  ];
  draw("M91 92H589M91 354H589M104 67V372", 2.3);
  for (let i = 0; i <= 12; i++) {
    const x = 106 + i * 39;
    draw(`M${x} 84V359`, i % 3 ? 0.8 : 1.6, ink + "80");
  }
  activities.forEach((row, i) => {
    const y = 103 + i * 42;
    fill(ellipse(68, y + 6, 7), ink);
    draw(`M55 ${y + 26}q13-28 26 0Z`, 1.2, ink, colors[i % 5]);
    row.forEach((v, j) => {
      const x = 110 + 39 * j;
      const d = `M${x} ${y}l34 -1 -2 28 -32 2Z`;
      draw(d, 1.1, colors[v], colors[v] + (v === 4 ? "30" : "af"));
    });
  });
  draw("M104 69a12 12 0 0 1 24 0ZM97 70h37M116 49v-9M98 55l-6-6M133 55l7-7", 3, brick);
  draw("M565 43a16 16 0 1 0 16 19q-19 3-16-19", 2, ink, blue + "88");
  for (let i = 0; i < 5; i++) {
    fill(ellipse(127 + i * 84, 377, 6), colors[i]);
    draw(`M${140 + i * 84} 377h38`, 2);
  }
  ctx.save();
  ctx.translate(357, 222);
  ctx.rotate(0.12);
  draw(ellipse(0, 0, 44, 151), 3.6, brick);
  ctx.restore();
}

function gathering(s: Drawing) {
  const { draw, fill, hatch, ctx } = s;
  draw(ellipse(320, 311, 229, 53), 1, ink + "52", ink + "15");
  draw("M310 199h20v95l68 24h-154l66-24Z", 2, ink, blue + "50");
  function chair(x: number, y: number, angle: number, color: string) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, 0.57);
    ctx.rotate(angle);
    draw("M-32 10v48M32 10v48", 4);
    draw("M-51-13Q-56-44-32-44H36Q56-39 50-10L46 41H-45Z", 2.5, ink, paper);
    draw("M-53 5Q-46-34-24-29L21-29Q46-34 48 4L65 55L48 62L20 28L-30 31L-38 82L-56 80Z", 3.5, ink, color);
    hatch("M-48 0L-15-18L-4 12L-40 30Z");
    draw(ellipse(0, -1, 25, 34), 2, ink, ink);
    draw("M-59-4Q0-36 58-6", 5);
    ctx.restore();
  }
  chair(224, 138, -0.42, brick);
  chair(414, 134, 0.5, sage);
  chair(82, 238, -1.6, blue);
  chair(557, 239, 1.64, sand);
  draw(ellipse(320, 217, 176, 79), 4, ink, "#e1c399");
  draw(ellipse(320, 208, 176, 77), 2.8, ink, paper);
  draw("M240 206l72-30 59 29-76 32ZM370 234l21-32 54 9-27 32Z", 2, ink, "#d4dcd5");
  draw("M226 242l32 11M272 204l34-12M399 195l21-21", 4, brick);
  for (const [x, y] of [[199, 194], [352, 161], [461, 202]]) {
    draw(ellipse(x, y, 11, 6), 3, ink, sand);
    fill(ellipse(x, y + 1, 7, 4), ink);
  }
  chair(219, 301, 3.6, sage);
  chair(413, 304, 2.62, brick);
  draw("M88 124Q316-26 545 106l-15-23m15 23-26 3", 3.5, brick);
}

function mountains({ draw, wash, hatch, fill }: Drawing) {
  fill(ellipse(459, 117, 41), sand + "aa");
  wash("M17 204L104 112L138 140L186 95L230 124L304 57L373 120L416 128L470 177L537 111L629 187L628 234L21 254Z", "#c2ccd0", 0.7);
  wash("M20 212L105 112L78 180L132 168L172 131L157 196L297 62L242 157L287 123L232 218Z", blue);
  wash("M308 68L314 112L387 200L347 137L364 143L387 174L372 133ZM383 194L538 111L501 169L554 141L629 193L575 220Z", blue);
  hatch("M193 182L303 57L257 175L272 154L232 218H170ZM466 179L537 111L490 188Z");
  draw("M22 215L105 112L129 141L182 97L213 120L234 120L266 90L272 95L304 57L369 119L411 129L466 175L537 111L583 144L624 177", 2.8);
  wash("M12 219L120 174L290 245L464 209L605 163L629 198L629 266L520 248L397 273L326 276L230 261L16 279Z", sage, 0.43);
  wash("M12 279L42 249L192 254L317 267L457 233L628 202L628 243L522 257L398 299L293 307L89 287Z", blue, 0.48);
  draw("M56 294L172 283L213 288M490 268l83-23M519 274l62-18M204 320l195-28M152 335l172-18M437 324l165-28M376 331l128-14", 1.6, blue);
}

function station(s: Drawing) {
  const { draw, hatch, fill, wash } = s;
  draw("M110 254L113 324M204 250V322M339 268V325M418 295V352M513 234V324", 8);
  wash("M78 316L419 345L591 302L568 326L431 371L48 336Z", blue, 0.43);
  draw("M74 239L219 208L304 216L303 265L173 294L74 277Z", 3, ink, paper);
  draw("M74 239L173 253L302 218M173 253V294", 3);
  hatch("M173 253L303 218L303 266L173 294Z");
  draw("M88 247L161 258V274L88 264Z", 2, ink, blue);
  draw("M231 206L366 162L548 188V286L418 332L231 305Z", 4.6, ink, paper);
  draw("M231 206L418 233L548 188M418 233V332", 3.6);
  wash("M420 234L546 189V285L420 331Z", blue, 0.7);
  hatch("M420 234L546 189V285L420 331Z");
  draw("M246 226L398 245V278L246 257ZM438 249L529 218V251L438 284Z", 3, ink, ink);
  for (let x = 266; x < 400; x += 23)
    draw(`M${x} ${225 + (x - 245) / 8}v34`, 3.7, paper);
  draw("M267 197L354 172L441 184L350 209Z", 2, ink, blue);
  draw("M369 146v46M364 152l27 6M324 151v23M270 281l126 18", 4, brick);
  draw("M567 182V331M568 183l38 12-39 8Z", 3, brick);
  fill("M568 183l38 12-39 8Z", brick);
  figure(s, 179, 346, 45, brick);
  figure(s, 148, 356, 52, blue);
}

function habitat(s: Drawing, lattice: boolean) {
  const { draw, wash, hatch, pen, fill } = s;
  const shell = "M60 291Q75 61 320 47Q565 61 580 291";
  draw("M44 290H596M320 22V390M73 63H567", 1.2, pen + "78");
  if (lattice) {
    draw(ellipse(320, 293, 259, 67), 4, pen, paper + "19");
    draw(ellipse(320, 293, 219, 53), 1.6);
    draw(shell, 4);
    const rib = (latitude: number, longitude: number) => {
      const radius = Math.sin(latitude);
      const x = 320 + radius * 260 * Math.cos(longitude);
      const y = 292 - 244 * Math.cos(latitude) + radius * 67 * Math.sin(longitude);
      return `${x} ${y}`;
    };
    for (let i = 0; i < 6; i++) {
      const t = i * Math.PI / 12;
      const r = Math.sin(t);
      if (i) draw(ellipse(320, 292 - Math.cos(t) * 244, 260 * r, 67 * r), 1.6);
      for (let j = 0; j < 12; j++) {
        const a = j * Math.PI / 12;
        draw(`M${rib(t, a)}L${rib(t + Math.PI / 12, a)}L${rib(t, a + Math.PI / 12)}`, 2);
      }
    }
    draw("M80 361L560 361M80 349v24M560 349v24", 1.7);
    return;
  }
  wash(shell, "#94b0b0", 0.35);
  for (let x = 118; x < 540; x += 50)
    draw(`M${x} ${60 + Math.pow((x - 320) / 25, 2) * 1.43}V292`, 2.2, ink + "b0");
  draw(shell, 6);
  draw("M102 163H540M71 235H571M246 65L217 292M385 65L418 292", 3.5);
  draw("M81 190H221V207H81ZM417 190H552V207H417Z", 3, ink, ink);
  hatch("M61 283L77 210H203V289ZM431 210H560L572 289H431Z");
  draw("M31 293H607M47 306H589M116 190V293M521 190V293", 6);
  wash("M59 312H578L524 340L328 373L146 348Z", blue, 0.29);
  draw(ellipse(321, 315, 171, 47), 2);
  for (const [x, direction] of [[144, 1], [499, -1]]) {
    s.ctx.save();
    s.ctx.translate(x, 249);
    s.ctx.scale(direction, 1);
    draw("M0 40L-4 0H16L26 20H87L94 41Z", 2, ink, "#b17555");
    draw("M13 40V55M84 40V55", 3);
    s.ctx.restore();
  }
  fill(ellipse(318, 276, 56, 8), ink);
  draw("M318 276V312M289 312H347", 5);
  figure(s, 170, 270, 65, sage, true);
  figure(s, 479, 270, 63, brick, true, -1);
  figure(s, 387, 305, 79, blue, false, -1);
  figure(s, 150, 190, 61, brick);
  draw("M268 157Q316 190 379 157l-5 17m5-17-18 1", 3.6, brick);
}

function sequence({ draw, fill, ctx }: Drawing) {
  draw("M68 66H575l-15-9m15 9-15 10", 2.6, brick);
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 2; row++) {
      ctx.save();
      ctx.translate(142 + col * 177, 153 + row * 151);
      const offset = col === 1 && row === 1 ? 32 : 0;
      draw("M-75-63H75V63H-75Z", 2.3, ink, paper + "77");
      draw("M-60 43H55M-37-44V42M0-44V42M37-44V42", 1, ink + "80");
      draw(ellipse(-46 + col * 45, -33 + (col === 1 ? 47 : 0) - offset, 17), 2, ink, col === 1 ? brick : sage);
      fill("M-40 32h80v10h-80Z", blue);
      if (offset) draw(ellipse(0, -12, 34, 47), 3, brick);
      ctx.restore();
    }
  }
}

function truss(s: Drawing) {
  const { draw, hatch, fill, pen } = s;
  draw("M58 293H582M58 350H582M106 71V362M531 71V362M59 143H582", 1.25, pen + "74");
  const node = (i: number) => `${106 + i * 53} ${i % 2 ? 143 : 237}`;
  for (let i = 0; i <= 8; i++) {
    if (i < 8) draw(`M${node(i)}L${node(i + 1)}`, 7);
    if (i < 7) draw(`M${node(i)}L${node(i + 2)}`, 4.5);
    if (i % 2) draw(`M${106 + i * 53} 78v43l-9-13m9 13 9-13`, 3, "#f2bd7d");
    fill(ellipse(106 + i * 53, i % 2 ? 143 : 237, 7), pen);
  }
  for (const x of [106, 530]) {
    draw(`M${x} 244l-26 40h52Z`, 3);
    draw(`M${x - 35} 291h70`, 4.5);
    hatch(`M${x - 35} 291h70v25h-70Z`);
  }
  draw("M106 237L159 143H477L530 237M318 236L265 143", 4.6, "#f2bd7d");
  draw(ellipse(265, 143, 28), 2.4, "#f2bd7d");
  figure(s, 306, 347, 87, "#f2bd7d");
}

// 拍摄用的示意图与详情共用一份画稿。短图注随纸张一起转动。
function caption({ ctx, pen }: Drawing, text: string, x: number, y: number) {
  ctx.fillStyle = pen;
  ctx.font = 'bold 27px "KaiTi", "STKaiti", serif';
  ctx.textAlign = "center";
  ctx.fillText(text, x, y);
}

function seat(s: Drawing, x: number, y: number, facing: number, color: string) {
  s.ctx.save();
  s.ctx.translate(x, y);
  s.ctx.scale(facing, 1);
  s.draw("M-21-61V-25H17V0M-21-25V0", 5);
  figure(s, 0, 0, 108, color, true);
  s.ctx.restore();
}

function activity(s: Drawing) {
  const { draw, fill, ctx } = s;
  // 两个时刻各画一次公共舱，避免把坐着交谈的人也计入运动的六人。
  for (const x of [178, 464]) {
    draw(ellipse(x, 259, 135, 54), 2.5, ink, sage + "2b");
    draw(ellipse(x, 259, 117, 39), 1.6, sage);
  }
  draw("M321 67V364", 1.4, ink + "66");
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.translate(93 + i % 3 * 75 + (i < 3 ? 0 : 20), i < 3 ? 233 : 291);
    if (i < 3) ctx.scale(0.86, 0.86);
    fill(ellipse(0, 0, 27, 5), ink + "28");
    fill(ellipse(0, -86, 8, 10), ink);
    draw("M-8-68L-25-86L-31-102M8-68L25-86L31-102M-4-40L-20-2H-26M5-40L21-2H27", 5);
    draw("M-11-71Q0-77 11-71L9-37H-9Z", 2, ink, [brick, sage, blue][i % 3]);
    ctx.restore();
  }
  seat(s, 451, 267, 1, blue);
  seat(s, 547, 269, -1, brick);
  draw("M397 100Q397 74 442 74T487 100Q487 122 454 124L442 141V123Q397 122 397 100Z", 3, ink, paper);
  draw("M495 124Q495 104 531 104T567 124Q567 143 544 144V159L531 144Q495 144 495 124Z", 2.5, ink, sand + "77");
  for (const x of [426, 442, 458]) fill(ellipse(x, 99, 4), brick);
  caption(s, "六人运动", 178, 365);
  caption(s, "边上交谈", 464, 365);
}

function folding(s: Drawing) {
  const { draw, hatch, wash } = s;
  for (const open of [false, true]) {
    const x = open ? 307 : 54, w = open ? 230 : 126;
    const folds = new Path2D();
    folds.moveTo(x, 260);
    // 两幅轴测图保留相同数量的折痕。
    for (let i = 0; i < 10; i++) {
      const a = x + w * i / 10, b = x + w * (i + 1) / 10;
      const h = open ? 7 : 53, y = 260 - (i % 2) * h, z = 260 - (1 - i % 2) * h;
      const face = `M${a} ${y}l65-91L${b + 65} ${z - 91}l-65 91Z`;
      draw(face, 2, ink, i % 2 ? "#91adad" : "#e5e8dc");
      if (i % 2 && !open) hatch(face);
      folds.lineTo(b, z);
    }
    draw(folds, 4, brick);
    wash(`M${x} 262h${w}l65-91 7 8-65 96h-${w}Z`, blue, 0.2);
    draw(`M${x} 299h${w}M${x} 290v18M${x + w} 290v18`, 2);
  }
  draw("M241 223H299l-16-12m16 12-16 12", 5, brick);
  caption(s, "折起运输", 130, 358);
  caption(s, "到达后展开", 434, 358);
}

const membrane = "M58 302C78 2 562 2 582 302Z";

function airHall(s: Drawing) {
  const { draw, fill, hatch, pen } = s;
  const gold = "#ffca89";
  draw(membrane, 5, pen, "#9ad1d343");
  draw("M44 303H596M77 319H564", 3);
  hatch("M59 305H581V319H59Z");
  draw("M320 199V94l-13 19m13-19 13 19M204 221L153 149l-1 22m1-22 21 6M436 221L487 149l1 22m-1-22-21 6", 5, gold);
  draw("M490 302V220H465V188M466 211H436l8 22h16l6-22M442 216l16 12M461 216l-15 13", 3);
  draw("M226 218Q323 137 434 205", 1.5, gold);
  fill(ellipse(370, 181, 12), gold);
  draw("M358 181h24M366 170q11 10 3 22", 1.6, ink);
  figure(s, 216, 302, 89, sand);
  figure(s, 398, 302, 86, sage, false, -1);
  draw("M90 341H550l-16-7m16 7-16 7M90 341l16-7m-16 7 16 7", 2.3, gold);
  caption(s, "室内气压略高，膜面向外撑紧", 320, 385);
}

function pressure(s: Drawing) {
  const { draw, fill, wash } = s;
  // 只比较同一处膜两侧的压力，不给示意箭头附加数值或比例。
  wash("M43 222Q320 112 597 222V358H43Z", blue, 0.24);
  draw("M43 210Q320 100 597 210V222Q320 112 43 222Z", 3, ink, sand);
  for (let i = -2; i <= 2; i++) {
    s.ctx.save();
    s.ctx.translate(320 + i * 98, 162 + 6.9 * i * i);
    s.ctx.rotate(i * 0.14);
    draw("M0-53V-14l-9-13m9 13 9-13", 4, brick);
    draw("M0 127V14l-12 18m12-18 12 18", 6, blue);
    s.ctx.restore();
  }
  for (let i = 0; i < 8; i++) {
    fill(ellipse(68 + 70 * i, 90 + 24 * Math.sin(i * 2), 3), brick + "8e");
    for (let j = 0; j < 5; j++)
      fill(ellipse(63 + 71 * i + (j * 31 + i * 17) % 60, 235 + j * 22, 3.4), blue + "93");
  }
  caption(s, "火星舱外", 320, 68);
  caption(s, "舱内", 320, 354);
}

function cabinView(s: Drawing) {
  const { ctx, draw, fill, hatch } = s;
  ctx.save();
  ctx.clip(new Path2D("M30 36H610V308H30Z"));
  ctx.translate(85, 34);
  ctx.scale(0.96, 0.9);
  mountains(s);
  ctx.restore();
  // 前景的钢架框住山脊，视线从座位出发。
  fill("M27 309H613L527 372H98Z", blue + "30");
  draw("M36 310H604M72 311L37 364M547 311L592 361", 4);
  hatch("M35 313H605L579 330H61Z", blue + "88");
  const frame = "M58 310L123 50H144L83 310ZM554 310L489 50H510L579 310ZM110 52H521V69H110Z";
  draw(frame, 3, ink, "#91a4a8");
  draw("M113 184L248 68M519 184L386 68", 9);
  seat(s, 160, 331, 1, brick);
  ctx.setLineDash([8, 6]);
  draw("M170 260L377 86", 3.5, brick);
  ctx.setLineDash([]);
  draw(ellipse(377, 86, 14), 2.8, brick);
  caption(s, "坐在公共舱里向外看", 320, 387);
}

function taskLighting(s: Drawing) {
  const { ctx, draw, fill, hatch } = s;
  const shade = "M58 302C68 152 194 77 320 77V302Z";
  ctx.save();
  ctx.clip(new Path2D(membrane));
  ctx.translate(285, 94);
  ctx.scale(0.57, 0.59);
  mountains(s);
  ctx.restore();
  fill(shade, "#536f84b0");
  draw(membrane, 4);
  draw("M58 302C68 152 194 77 320 77", 14, blue);
  draw("M320 77C446 77 572 152 582 302", 10, sand);
  draw("M320 77V302", 1.6, ink + "80");
  draw("M40 303H600", 5);
  hatch("M58 307H582V324H58Z");
  seat(s, 136, 302, 1, sand);
  draw("M180 254H287M192 254V302M274 254V302M233 254V236", 4);
  draw("M189 173H277V237H189Z", 4, ink, paper);
  draw("M201 219L217 200L235 211L263 183", 4, brick);
  draw("M201 186V226H265", 2);
  seat(s, 379, 302, 1, sage);
  ctx.setLineDash([7, 6]);
  draw("M389 230L458 128", 3, brick);
  ctx.setLineDash([]);
  caption(s, "科研区调暗", 184, 372);
  caption(s, "休息区看山", 461, 372);
}

function portholes(s: Drawing) {
  const { ctx, draw, fill, hatch } = s;
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.translate(190 * i, 0);
    const opening = "M58 149a71 71 0 0 1 142 0V246a71 71 0 0 1-142 0Z";
    draw("M44 149a85 85 0 0 1 170 0V246a85 85 0 0 1-170 0Z", 4.3, ink, paper);
    hatch("M44 149a85 85 0 0 1 170 0V246a85 85 0 0 1-170 0Z");
    draw(opening, 3, ink, paper);
    ctx.save();
    ctx.clip(new Path2D(opening));
    ctx.translate(-47, 38);
    ctx.scale(0.53, 0.85);
    mountains(s);
    ctx.restore();
    fill(opening, ["#29445912", "#29445969", "#112e45ce"][i]);
    draw("M86 102l-19 73M111 90l-41 138", 3.8, "#ffffff99");
    draw("M96 362h66", 2.7);
    fill(ellipse(99 + i * 31, 362, 7), brick);
    ctx.restore();
  }
}

function daylight(s: Drawing, split: boolean) {
  const { draw, fill, wash, hatch } = s;
  fill(ellipse(89, 81, 28), sand);
  draw("M88 44V26M54 82H33M65 54L51 39M118 59l17-14", 3, brick);
  draw("M47 334H598M92 322H550M123 322V163H518V320", 5);
  draw("M113 171H530M111 151H530", 3);
  fill("M111 151H530V170H111Z", blue + "42");
  if (split) hatch("M121 151H320V170H121Z");
  for (const x of [127, 222, 320, 420, 514]) draw(`M${x} 151v20`, 4);
  wash("M116 73L402 171L556 316L414 317L304 173Z", sand, 0.57);
  wash("M99 105L219 152L296 320L141 320L168 171Z", sand, 0.26);
  draw("M105 101L202 155L189 258m13-103 37 96m-37-96L151 260M113 73L358 163L481 285l-14-4m14 4-3-14", 3.2, brick);
  figure(s, 277, 319, 94, sage);
  figure(s, 465, 319, 102, blue);
  draw("M54 345H583", 1.2);
  hatch("M85 346H570V366H85Z");
}

function observation(s: Drawing) {
  const { draw, fill, wash, ctx } = s;
  ctx.save();
  const frame = "M293 53H577V357H293Z";
  ctx.clip(new Path2D(frame));
  mountains(s);
  ctx.restore();
  draw(frame, 4);
  draw("M310 37V377M559 37V377M277 70H596M277 337H598", 1.4);
  wash("M139 213L439 113V301Z", sand, 0.32);
  draw("M49 214Q117 128 199 213Q121 291 49 214ZM66 162Q139 117 211 182", 5, ink, paper);
  draw(ellipse(131, 210, 32), 3, ink, sage);
  fill(ellipse(143, 210, 16), ink);
  fill(ellipse(136, 204, 5), paper);
  const points = [[364, 172, 18], [434, 131, 35], [524, 244, 24], [362, 263, 42]];
  draw("M203 209L364 172L434 131L524 244L362 263", 2.8, brick);
  for (const [x, y, r] of points) draw(ellipse(x, y, r), 2.7, brick, brick + "44");
}

function excerpt({ draw, fill, ctx }: Drawing, idea: Inspiration) {
  for (let i = 0; i < 6; i++) {
    draw(`M68 ${102 + i * 48}h510`, 1.5, blue + "6b");
    fill(ellipse(44, 99 + i * 48, 7.5), "#b8a992");
  }
  draw("M94 45V390", 2, brick + "80");
  if (idea.art === "memory") {
    draw("M130 110V53H181V110L155 88Z", 2, ink, brick);
  } else {
    ctx.fillStyle = brick;
    ctx.font = "bold 112px Georgia,serif";
    ctx.fillText("“", 124, 129);
  }
  // Snippets are painted as literal text, never passed to a markup parser.
  const words = Array.from((idea.quote || idea.body).replace(/\s+/g, " ").trim());
  const lines = Math.min(4, Math.ceil(words.length / 13));
  ctx.fillStyle = ink;
  ctx.font = '32px "KaiTi", "STKaiti", serif';
  for (let i = 0; i < lines; i++) {
    const clipped = i === 3 && words.length > 52;
    const row = words.slice(i * 13, i * 13 + (clipped ? 12 : 13)).join("");
    ctx.fillText(row + (clipped ? "…" : ""), 127, 143 + i * 48, 424);
  }
  draw("M122 153q86-6 189 0", 3.6, brick);
  draw("M411 356q58-42 80-22t63-16M440 368l91-40", 2.1, blue);
}

export function drawIdea(idea: Inspiration): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 430;
  const ctx = canvas.getContext("2d")!;
  const art = idea.art;
  const s = sketchbook(ctx, idea.id, art === "structure" || art === "dome" || art === "airHall");
  ctx.save();
  // 剪影、透光的描图纸和整页蓝晒交替出现，留出能看见场景的空隙。
  if (art === "lounge" || art === "landscape" || art === "light") {
    ctx.clip(new Path2D(art === "lounge"
      ? "M10 291L42 200L80 113L168 65L246 37L340 20L438 43L543 118L608 207L624 314L543 361L366 404L156 391L25 347Z"
      : "M10 70L102 13L267 41L374 20L510 42L621 99L633 295L574 369L442 397L256 380L106 407L23 351Z"));
  }
  if (art !== "window" && art !== "people") {
    ctx.globalAlpha = ["plan", "gaze", "light", "schedule"].includes(art) ? 0.66 : 1;
    s.sheet(["landscape", "notebook", "quote", "lounge"].includes(art));
    ctx.globalAlpha = 1;
  }
  switch (art) {
    case "activityPlan": {
      // 只表达平面上的功能邻接，不预设建筑轮廓或结构。
      const groups = [[126,132,77,"小组讨论"],[148,315,66,"安静交流"],
        [494,114,67,"安静交流"],[512,293,79,"小组讨论"]] as const;
      ctx.strokeStyle="#968e80";
      ctx.lineWidth=2.5;
      ctx.setLineDash([7,7]);
      for(const [x,y,r] of groups){
        const a=Math.atan2(y-215,x-320), dx=Math.cos(a), dy=Math.sin(a);
        ctx.beginPath();ctx.moveTo(320+dx*119,215+dy*119);
        ctx.lineTo(x-r*dx,y-r*dy);ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.textAlign="center";ctx.textBaseline="middle";
      function bubble(x:number,y:number,r:number,label:string,center=false){
        ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
        ctx.fillStyle=center?"#f3cfaf":"#d5e5dd";ctx.fill();
        ctx.lineWidth=3;ctx.strokeStyle=center?"#ad603c":"#588072";ctx.stroke();
        ctx.fillStyle=center?"#783e26":"#305a50";
        ctx.font=(center?"bold 32px":"bold 23px")+" sans-serif";
        ctx.fillText(label,x,y);
      }
      bubble(320,215,119,"集体活动",true);
      for(const [x,y,r,label] of groups)bubble(x,y,r,label);
      break;
    }
    case "overlap":
      ctx.textAlign="center";ctx.font="bold 26px sans-serif";
      for(const [x,y,name,color] of [[251,174,"生活","#9170ce"],[389,174,"科研","#3f90b2"],[320,283,"交流","#c17a43"]] as const){
        ctx.beginPath();ctx.arc(x,y,119,0,Math.PI*2);ctx.fillStyle=color+"47";ctx.fill();
        ctx.lineWidth=3;ctx.strokeStyle=color;ctx.stroke();ctx.fillStyle="#333052";
        ctx.fillText(name,x+(x-320)*0.55,y+(y-215)*0.75);
      }
      ctx.font="bold 19px sans-serif";ctx.fillText("共享",320,210);break;
    case "fairing":
      ctx.lineWidth=4;ctx.strokeStyle="#413961";ctx.fillStyle="#ded6f3";
      {const shell=new Path2D("M108 363V180 Q108 94 218 38 Q328 94 328 180V363Z");
      ctx.fill(shell);ctx.stroke(shell);}
      ctx.strokeStyle="#6551a2";ctx.setLineDash([9,7]);ctx.strokeRect(134,155,168,184);ctx.setLineDash([]);
      ctx.fillStyle="#67549b";
      for(let i=0;i<6;i++)ctx.fillRect(150+i*24,172,13,148);
      ctx.font="bold 23px sans-serif";ctx.fillStyle="#413961";
      ctx.fillText("整流罩",395,119);ctx.fillText("可用包络",395,196);ctx.fillText("分段杆件",395,276);
      ctx.stroke(new Path2D("M302 110H385 M302 187H385 M280 268H385"));break;
    case "plan": case "zones": floorPlan(s, art === "zones"); break;
    case "schedule":
      if (idea.id === "card/sequence") sequence(s);
      else schedule(s);
      break;
    case "people": gathering(s); break;
    case "activity": activity(s); break;
    case "folding": folding(s); break;
    case "airHall": airHall(s); break;
    case "pressure": pressure(s); break;
    case "cabinView": cabinView(s); break;
    case "taskLighting": taskLighting(s); break;
    case "lounge": case "dome": habitat(s, art === "dome"); break;
    case "structure": truss(s); break;
    case "station": case "landscape":
      mountains(s);
      if (art === "station") station(s);
      else {
        figure(s, 487, 354, 69, brick);
        s.draw("M350 369l115-19 68 3 63-14", 2.7);
      }
      break;
    case "window": portholes(s); break;
    case "material": case "light": daylight(s, art === "material"); break;
    case "gaze": observation(s); break;
    default: excerpt(s, idea);
  }
  ctx.restore();
  return canvas;
}
