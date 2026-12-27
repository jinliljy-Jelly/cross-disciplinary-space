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
  const s = sketchbook(ctx, idea.id, art === "structure" || art === "dome");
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
    case "plan": case "zones": floorPlan(s, art === "zones"); break;
    case "schedule":
      if (idea.id === "card/sequence") sequence(s);
      else schedule(s);
      break;
    case "people": gathering(s); break;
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
