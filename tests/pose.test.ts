import { test } from "node:test";
import assert from "node:assert/strict";
import { Bone, Group, Quaternion } from "three";
import {
  PoseController,
  defaults,
  mapRig,
  validateConfig,
  roles,
} from "../src/avatar/pose";
function fixture() {
  const root = new Group();
  const bones = new Map<string, Bone>();
  for (const role of roles) {
    const b = new Bone();
    b.name = defaults[role].bone;
    b.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 } as never, 0.2);
    root.add(b);
    bones.set(b.name, b);
  }
  return { root, bones };
}
function finish(c: PoseController) {
  for (let i = 0; i < 150 && c.busy; i++) c.update(1 / 60);
  assert.equal(c.busy, false);
}
test("20 complete nod/raise/reset cycles preserve exact initial quaternions", () => {
  const { root, bones } = fixture();
  const initial = new Map(
    [...bones].map(([n, b]) => [n, b.quaternion.clone()]),
  );
  const c = new PoseController(root, structuredClone(defaults));
  for (let i = 0; i < 20; i++) {
    assert.ok(c.play("nod"));
    finish(c);
    for (const [n, b] of bones) assert.ok(b.quaternion.equals(initial.get(n)!));
    assert.ok(c.play("raise"));
    assert.equal(c.play("nod"), false);
    finish(c);
    assert.ok(c.raised);
    assert.ok(
      !bones.get("RightArm")!.quaternion.equals(initial.get("RightArm")!),
    );
    assert.ok(c.play("reset"));
    finish(c);
    assert.equal(c.raised, false);
    for (const [n, b] of bones) assert.ok(b.quaternion.equals(initial.get(n)!));
  }
});
test("a new action after raised pose resets before playing and ends at rest", () => {
  const { root, bones } = fixture();
  const original = bones.get("RightArm")!.quaternion.clone();
  const c = new PoseController(root, defaults);
  c.play("raise");
  finish(c);
  c.play("nod");
  finish(c);
  assert.equal(c.raised, false);
  assert.ok(bones.get("RightArm")!.quaternion.equals(original));
});
test("missing bones disable relevant actions", () => {
  const c = new PoseController(new Group(), defaults);
  assert.equal(c.canNod, false);
  assert.equal(c.canRaise, false);
  assert.equal(c.play("nod"), false);
  assert.equal(c.play("raise"), false);
});
test("Mixamo name detection uses exact normalized aliases", () => {
  const root = new Group();
  const arm = new Bone();
  arm.name = "mixamorig:RightArm";
  root.add(arm);
  assert.equal(mapRig(root).rightUpperArm.bone, arm.name);
  assert.equal(mapRig(root).head.bone, "");
});
test("config validation rejects invalid or duplicated mappings and non-finite angles", () => {
  const { root } = fixture();
  assert.deepEqual(validateConfig(defaults, root), defaults);
  assert.throws(() =>
    validateConfig(
      { ...defaults, head: { ...defaults.head, bone: "Missing" } },
      root,
    ),
  );
  assert.throws(() =>
    validateConfig(
      { ...defaults, head: { ...defaults.head, degrees: NaN } },
      root,
    ),
  );
  assert.throws(() =>
    validateConfig(
      { ...defaults, neck: { ...defaults.neck, bone: "Head" } },
      root,
    ),
  );
});
test("zero and very large time steps finish deterministically without drift", () => {
  const { root, bones } = fixture();
  const q = bones.get("Head")!.quaternion.clone();
  const c = new PoseController(root, defaults);
  c.play("nod");
  c.update(0);
  assert.ok(bones.get("Head")!.quaternion.equals(q));
  c.update(10);
  assert.equal(c.busy, false);
  assert.ok(bones.get("Head")!.quaternion.equals(q));
  assert.ok(q instanceof Quaternion);
});
import { readFile } from "node:fs/promises";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { SkinnedMesh, Vector3 } from "three";
test("delivered GLB loads with a complete mapped rig and moves its actual skinned hand", async () => {
  const bytes = await readFile(
    new URL("../public/assets/models/demo-academician.glb", import.meta.url),
  );
  const data = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const gltf = await new GLTFLoader().parseAsync(data, "");
  const config = mapRig(gltf.scene);
  assert.equal(roles.filter((r) => config[r].bone).length, 5);
  const c = new PoseController(gltf.scene, config);
  const hand = gltf.scene.getObjectByName("RightHand") as SkinnedMesh;
  assert.ok(hand?.isSkinnedMesh);
  gltf.scene.updateMatrixWorld(true);
  hand.skeleton.update();
  const vertex = new Vector3().fromBufferAttribute(
    hand.geometry.attributes.position,
    0,
  );
  const rest = hand.applyBoneTransform(0, vertex.clone());
  c.play("raise");
  finish(c);
  gltf.scene.updateMatrixWorld(true);
  hand.skeleton.update();
  const raised = hand.applyBoneTransform(0, vertex.clone());
  assert.ok(raised.y > rest.y + 0.4);
  for (let i = 0; i < 20; i++) {
    c.play("reset");
    finish(c);
    c.play("nod");
    finish(c);
    c.play("raise");
    finish(c);
  }
  c.play("reset");
  finish(c);
  gltf.scene.updateMatrixWorld(true);
  hand.skeleton.update();
  assert.ok(
    hand.applyBoneTransform(0, vertex.clone()).distanceTo(rest) < 1e-10,
  );
});

async function loadTripoCharacter(suffix: "" | "-b") {
  const bytes = await readFile(
    new URL(`../public/assets/models/character${suffix}.glb`, import.meta.url),
  );
  const jsonLength = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
  // Skip texture decoding in Node while preserving the geometry, skin, and joints.
  doc.materials = doc.materials.map(() => ({
    pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] },
  }));
  delete doc.images;
  delete doc.textures;
  const binStart = 20 + jsonLength;
  const bin = bytes.subarray(
    binStart + 8,
    binStart + 8 + bytes.readUInt32LE(binStart),
  );
  doc.buffers[0].uri =
    "data:application/octet-stream;base64," + bin.toString("base64");

  const { MeshoptDecoder } =
    await import("three/addons/libs/meshopt_decoder.module.js");
  if (!globalThis.ProgressEvent)
    globalThis.ProgressEvent = class extends Event {
      lengthComputable = false;
      loaded = 0;
      total = 0;
      constructor(type: string, init: ProgressEventInit = {}) {
        super(type);
        Object.assign(this, init);
      }
    } as typeof ProgressEvent;
  const { scene } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(JSON.stringify(doc), "");
  const profile = JSON.parse(
    await readFile(
      new URL(
        `../public/assets/models/character${suffix}-profile.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  );
  scene.rotation.y = (profile.rotationY * Math.PI) / 180;

  const bones = new Map<string, Bone>();
  const axes = {
    x: new Vector3(1, 0, 0),
    y: new Vector3(0, 1, 0),
    z: new Vector3(0, 0, 1),
  };
  scene.traverse((object) => {
    if (!(object as Bone).isBone) return;
    const name = object.name.replace(/^mixamorig\d*[:_]?/i, "");
    bones.set(name, object as Bone);
    const offset = profile.restPose[name] as
      { axis: keyof typeof axes; degrees: number } | undefined;
    if (offset)
      object.quaternion.multiply(
        new Quaternion().setFromAxisAngle(
          axes[offset.axis],
          (offset.degrees * Math.PI) / 180,
        ),
      );
  });

  const detected = mapRig(scene);
  for (const role of roles) profile.joints[role].bone = detected[role].bone;
  const controller = new PoseController(
    scene,
    validateConfig(profile.joints, scene),
  );
  assert.ok(controller.canNod && controller.canRaise);
  assert.equal(bones.size, 65);
  return { bones, controller };
}

for (const [name, suffix] of [
  ["A", ""],
  ["B", "-b"],
] as const) {
  test(`Academician ${name} completes 20 cycles without pose drift`, async () => {
    const { bones, controller } = await loadTripoCharacter(suffix);
    const originals = new Map(
      [...bones.values()].map((bone) => [bone, bone.quaternion.clone()]),
    );
    for (let i = 0; i < 20; i++) {
      assert.ok(controller.play("raise"));
      finish(controller);
      assert.ok(controller.play("nod"));
      finish(controller);
      for (const [bone, rotation] of originals)
        assert.ok(bone.quaternion.equals(rotation));
    }
  });
}

test("Academician B matches A arm directions at rest and throughout the right-hand raise", async () => {
  const a = await loadTripoCharacter("");
  const b = await loadTripoCharacter("-b");
  const segments = [
    ["RightShoulder", "RightArm"],
    ["RightArm", "RightForeArm"],
    ["RightForeArm", "RightHand"],
    ["LeftArm", "LeftForeArm"],
    ["LeftForeArm", "LeftHand"],
  ];
  const direction = (bones: Map<string, Bone>, from: string, to: string) =>
    bones
      .get(to)!
      .getWorldPosition(new Vector3())
      .sub(bones.get(from)!.getWorldPosition(new Vector3()))
      .normalize();
  const compare = (pose: string) => {
    for (const [from, to] of segments) {
      const degrees =
        (direction(a.bones, from, to).angleTo(direction(b.bones, from, to)) *
          180) /
        Math.PI;
      assert.ok(
        degrees < 4,
        `${pose}: ${from} to ${to} differs by ${degrees.toFixed(2)}°`,
      );
    }
  };
  compare("rest");
  assert.ok(a.controller.play("raise"));
  assert.ok(b.controller.play("raise"));
  for (let i = 1; i <= 8; i++) {
    a.controller.update(0.1);
    b.controller.update(0.1);
    compare(`raise step ${i}`);
  }
  finish(a.controller);
  finish(b.controller);
  assert.ok(b.controller.raised);
  assert.ok(b.controller.play("reset"));
  finish(b.controller);
  a.controller.resetImmediately();
  compare("reset");
});
