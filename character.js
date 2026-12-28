// Character data and shared editor state.
let joints = [];
let bones = [];
let effects = [];

let selectedJoint = null;
let selectedBone = null;
let selectedEffect = null;
let dragging = false;
let connectMode = false;
let connectStart = null;
let nextJointId = 0;
let nextBoneId = 0;
let nextEffectId = 0;
let statusMessage = "";

// Undo/redo stores editable character snapshots, capped at 32 completed actions.
const MAX_HISTORY_STEPS = 32;
const BASIC_EFFECT_TYPES = [
  "Sphere",
  "Light Shaft",
  "Orb",
  "Ring",
  "Cloud",
  "Sparkles",
  "Good Aura",
  "Bad Aura",
];
let undoHistory = [];
let redoHistory = [];
let pendingHistoryAction = null;

function captureHistoryState(options = {}) {
  return {
    joints: joints.map((j) => ({ ...j, z: Number.isFinite(j.z) ? j.z : 0 })),
    bones: bones.map((b) => ({ ...b })),
    effects: effects.map((effect) => ({ ...effect, offset: { ...effect.offset } })),
    nextJointId,
    nextBoneId,
    nextEffectId,
    extensionsEnabled: options.extensionsEnabled !== undefined
      ? options.extensionsEnabled
      : (typeof extensionCheckbox !== "undefined" && extensionCheckbox ? extensionsEnabled() : false),
    selectedJoint,
    selectedBone,
    selectedEffect,
    animationKeyframes: typeof animationKeyframes !== "undefined" ? cloneKeyframes(animationKeyframes) : [],
    animationClips: typeof animationClips !== "undefined" ? animationClips.map((clip) => ({ id: clip.id, name: clip.name, trigger: normalizeAnimationTrigger(clip.trigger), priority: Number.isInteger(clip.priority) ? clip.priority : 0, interruptible: clip.interruptible !== false, playbackMode: clip.playbackMode || defaultPlaybackModeForName(clip.name), frameDurationMs: Number.isFinite(clip.frameDurationMs) ? clip.frameDurationMs : DEFAULT_KEYFRAME_DURATION_MS, keyframes: cloneKeyframes(clip.keyframes) })) : [],
    activeAnimationId: typeof activeAnimationId !== "undefined" ? activeAnimationId : null,
    nextAnimationId: typeof nextAnimationId !== "undefined" ? nextAnimationId : 1,
    selectedKeyframeId: typeof selectedKeyframeId !== "undefined" ? selectedKeyframeId : null,
    nextKeyframeId: typeof nextKeyframeId !== "undefined" ? nextKeyframeId : 1,
    timelineStartIndex: typeof timelineStartIndex !== "undefined" ? timelineStartIndex : 0,
  };
}

function sameHistoryData(a, b) {
  return JSON.stringify({
    joints: a.joints,
    bones: a.bones,
    effects: a.effects,
    nextJointId: a.nextJointId,
    nextBoneId: a.nextBoneId,
    nextEffectId: a.nextEffectId,
    extensionsEnabled: a.extensionsEnabled,
    animationKeyframes: a.animationKeyframes,
    animationClips: a.animationClips,
    activeAnimationId: a.activeAnimationId,
  }) === JSON.stringify({
    joints: b.joints,
    bones: b.bones,
    effects: b.effects,
    nextJointId: b.nextJointId,
    nextBoneId: b.nextBoneId,
    nextEffectId: b.nextEffectId,
    extensionsEnabled: b.extensionsEnabled,
    animationKeyframes: b.animationKeyframes,
    animationClips: b.animationClips,
    activeAnimationId: b.activeAnimationId,
  });
}

function beginHistoryAction(options = {}) {
  if (!pendingHistoryAction) pendingHistoryAction = captureHistoryState(options);
}

function cancelHistoryAction() {
  pendingHistoryAction = null;
}

function commitHistoryAction() {
  if (!pendingHistoryAction) return;
  const before = pendingHistoryAction;
  if (typeof syncActiveAnimation === "function") syncActiveAnimation();
  const after = captureHistoryState();
  pendingHistoryAction = null;
  if (sameHistoryData(before, after)) return;

  undoHistory.push(before);
  if (undoHistory.length > MAX_HISTORY_STEPS) undoHistory.shift();
  redoHistory = [];
  characterIsDirty = true;
}

function resetHistory() {
  undoHistory = [];
  redoHistory = [];
  pendingHistoryAction = null;
}

function restoreHistoryState(state) {
  joints = state.joints.map((j) => ({ ...j, z: Number.isFinite(j.z) ? j.z : 0 }));
  bones = state.bones.map((b) => ({ ...b }));
  effects = (state.effects || []).map((effect) => ({ ...effect, offset: { ...effect.offset } }));
  nextJointId = state.nextJointId;
  nextBoneId = state.nextBoneId;
  nextEffectId = state.nextEffectId ?? getNextNumericId(effects, "effect_");
  if (typeof animationKeyframes !== "undefined") {
    animationClips = (state.animationClips || []).map((clip) => ({ id: clip.id, name: clip.name, trigger: normalizeAnimationTrigger(clip.trigger), priority: Number.isInteger(clip.priority) ? clip.priority : 0, interruptible: clip.interruptible !== false, playbackMode: clip.playbackMode || defaultPlaybackModeForName(clip.name), frameDurationMs: Number.isFinite(clip.frameDurationMs) ? clip.frameDurationMs : DEFAULT_KEYFRAME_DURATION_MS, keyframes: cloneKeyframes(clip.keyframes) }));
    activeAnimationId = state.activeAnimationId ?? (animationClips[0] ? animationClips[0].id : null);
    nextAnimationId = state.nextAnimationId ?? 1;
    animationKeyframes = animationClips.find((clip) => clip.id === activeAnimationId)?.keyframes || cloneKeyframes(state.animationKeyframes || []);
    selectedKeyframeId = state.selectedKeyframeId ?? null;
    nextKeyframeId = state.nextKeyframeId ?? 1;
    timelineStartIndex = state.timelineStartIndex ?? 0;
  }
  selectedJoint = joints.some((j) => j.id === state.selectedJoint) ? state.selectedJoint : null;
  selectedBone = bones.some((b) => b.id === state.selectedBone) ? state.selectedBone : null;
  selectedEffect = effects.some((effect) => effect.id === state.selectedEffect) ? state.selectedEffect : null;
  if (selectedJoint) { selectedBone = null; selectedEffect = null; }
  if (selectedBone) { selectedJoint = null; selectedEffect = null; }
  if (selectedEffect) { selectedJoint = null; selectedBone = null; }
  connectMode = false;
  connectStart = null;
  dragging = false;
  if (typeof extensionCheckbox !== "undefined" && extensionCheckbox) {
    extensionCheckbox.checked(state.extensionsEnabled);
  }
  refreshJointSelect();
  refreshBoneSelect();
  if (typeof refreshEffectSelect === "function") refreshEffectSelect();
  rebuildBeamTypeOptions();
  syncProperties();
  characterIsDirty = true;
  statusMessage = "Character change restored from history.";
  statusMessageUntil = frameCount + 120;
  if (typeof threeLastCharacterSignature !== "undefined") threeLastCharacterSignature = "";
}

function undoAction() {
  commitHistoryAction();
  if (!undoHistory.length) return;
  redoHistory.push(captureHistoryState());
  const previous = undoHistory.pop();
  restoreHistoryState(previous);
}

function redoAction() {
  commitHistoryAction();
  if (!redoHistory.length) return;
  undoHistory.push(captureHistoryState());
  if (undoHistory.length > MAX_HISTORY_STEPS) undoHistory.shift();
  const next = redoHistory.pop();
  restoreHistoryState(next);
}

const canvasW = 1100;
const canvasH = 650;
const viewW = 780;

// Coordinates are stored in editor-space units: 100 units = 1 Workshop metre.
// The origin is at the centre of the player's feet, with room below it for negative Y.
const WORKSHOP_UNITS_PER_METRE = 100;
const JOINT_ORIGIN_X = viewW / 2;
const JOINT_ORIGIN_Y = canvasH - 35 - 100;

function editorToWorkshopPosition(x, y, z = 0) {
  return {
    x: (x - JOINT_ORIGIN_X) / WORKSHOP_UNITS_PER_METRE,
    y: (JOINT_ORIGIN_Y - y) / WORKSHOP_UNITS_PER_METRE,
    z: (Number.isFinite(z) ? z : 0) / WORKSHOP_UNITS_PER_METRE,
  };
}

function workshopToEditorPosition(x, y, z = 0) {
  return {
    x: JOINT_ORIGIN_X + x * WORKSHOP_UNITS_PER_METRE,
    y: JOINT_ORIGIN_Y - y * WORKSHOP_UNITS_PER_METRE,
    z: z * WORKSHOP_UNITS_PER_METRE,
  };
}

// Keep the full joint marker inside the drawable 2D viewport. The top toolbar
// and bottom status bar are not part of the modelling area.
const JOINT_MARKER_RADIUS = 10;
function constrainJointXTo2DView(x) {
  return constrain(x, JOINT_MARKER_RADIUS, viewW - JOINT_MARKER_RADIUS);
}
function constrainJointYTo2DView(y, viewportHeight = canvasH) {
  return constrain(y, 62 + JOINT_MARKER_RADIUS, viewportHeight - 35 - JOINT_MARKER_RADIUS);
}
const panelX = 780;

const standardBeamTypes = ["Bad Beam", "Good Beam", "Grapple Beam"];

const extensionBeamTypes = [
  "Brigitte Flail Chain Beam",
  "Echo Focusing Beam",
  "Junkrat Trap Chain Beam",
  "Mercy Heal Beam",
  "Mercy Boost Beam",
  "Moira Orb Heal Beam",
  "Moira Orb Damage Beam",
  "Moira Grasp Connected Beam",
  "Moira Coalescence Beam",
  "Orisa Halt Tendril Beam",
  "Orisa Amplifier Beam",
  "Symmetra Projector Beam",
  "Symmetra Turret Beam",
  "Torbjörn Turret Sight Beam",
  "Winston Tesla Cannon Beam",
  "Zarya Particle Beam",
  "Omnic Slicer Beam",
];

const workshopColors = {
  Aqua: [0, 234, 234],
  Blue: [39, 170, 255],
  Green: [69, 255, 87],
  "Lime Green": [160, 232, 27],
  Orange: [236, 153, 0],
  Purple: [161, 73, 197],
  Red: [200, 0, 19],
  "Sky Blue": [108, 190, 244],
  Turquoise: [0, 230, 151],
  White: [255, 255, 255],
  Yellow: [255, 255, 0],
  Black: [0, 0, 0],
  Gray: [127, 127, 127],
  Rose: [255, 50, 145],
  Violet: [100, 50, 255],
  "Team 1": [60, 120, 255],
  "Team 2": [255, 70, 70],
};

const workshopColorNames = Object.keys(workshopColors);

function createCharacter() {
  resetHistory();
  resetAnimationData();
  joints = [];
  bones = [];
  effects = [];
  nextJointId = 0;
  nextBoneId = 0;
  nextEffectId = 0;

  const cx = JOINT_ORIGIN_X;
  const y = 150;

  addJointAt("Head", cx, y);
  addJointAt("Neck", cx, y + 55);
  addJointAt("Chest", cx, y + 100);
  addJointAt("Hip", cx, y + 205);
  addJointAt("Left shoulder", cx - 40, y + 65);
  addJointAt("Left elbow", cx - 65, y + 115);
  addJointAt("Left hand", cx - 90, y + 165);
  addJointAt("Right shoulder", cx + 40, y + 65);
  addJointAt("Right elbow", cx + 65, y + 115);
  addJointAt("Right hand", cx + 90, y + 165);
  addJointAt("Left knee", cx - 35, y + 285);
  addJointAt("Left foot", cx - 50, y + 365);
  addJointAt("Right knee", cx + 35, y + 285);
  addJointAt("Right foot", cx + 50, y + 365);

  connectByName("Head", "Neck");
  connectByName("Neck", "Chest");
  connectByName("Chest", "Hip");
  connectByName("Neck", "Left shoulder");
  connectByName("Left shoulder", "Left elbow");
  connectByName("Left elbow", "Left hand");
  connectByName("Neck", "Right shoulder");
  connectByName("Right shoulder", "Right elbow");
  connectByName("Right elbow", "Right hand");
  connectByName("Hip", "Left knee");
  connectByName("Left knee", "Left foot");
  connectByName("Hip", "Right knee");
  connectByName("Right knee", "Right foot");

  // The example character uses Grapple Beams so its full skeleton is easy to see.
  bones.forEach((bone) => { bone.beamType = "Grapple Beam"; });

  selectedJoint = null;
  selectedBone = null;
  selectedEffect = null;
  connectMode = false;
  connectStart = null;

  refreshJointSelect();
  refreshBoneSelect();
  rebuildBeamTypeOptions();
  syncProperties();
  seedExampleAnimations();
}

function addJointAt(name, x, y, z = 0) {
  const joint = {
    id: "joint_" + nextJointId++,
    name,
    x,
    y,
    z,
  };

  joints.push(joint);
  return joint;
}

function connectByName(a, b) {
  const first = joints.find((j) => j.name === a);
  const second = joints.find((j) => j.name === b);

  if (first && second) {
    addBone(first.id, second.id);
  }
}

function addBone(from, to) {
  if (from === to) return null;

  const exists = bones.some(
    (b) => (b.from === from && b.to === to) || (b.from === to && b.to === from)
  );

  if (exists) return null;

  const bone = {
    id: "bone_" + nextBoneId++,
    from,
    to,
    beamType: "Good Beam",
    color: "Blue",
  };

  bones.push(bone);
  return bone;
}

// Effects are independent objects attached to a joint. Offsets use editor-space
// units (the same units as joint positions); size is a Workshop radius in metres.
function addEffect(jointId, effectType = "Sphere") {
  if (!joints.some((joint) => joint.id === jointId)) return null;
  if (!BASIC_EFFECT_TYPES.includes(effectType)) return null;

  const effect = {
    id: "effect_" + nextEffectId++,
    jointId,
    effectType,
    color: "Blue",
    size: 1,
    offset: { x: 0, y: 0, z: 0 },
  };
  effects.push(effect);
  return effect;
}

function getSelectedEffect() {
  return effects.find((effect) => effect.id === selectedEffect) || null;
}

function effectLabel(effect) {
  const joint = joints.find((item) => item.id === effect.jointId);
  return `${effect.effectType} — ${joint ? joint.name : "Missing joint"} (${effect.id})`;
}

function getEffectEditorPosition(effect) {
  const joint = joints.find((item) => item.id === effect.jointId);
  if (!joint) return null;
  return {
    x: joint.x + (effect.offset?.x || 0),
    y: joint.y + (effect.offset?.y || 0),
    z: (Number.isFinite(joint.z) ? joint.z : 0) + (effect.offset?.z || 0),
  };
}

function getSelectedJoint() {
  return joints.find((j) => j.id === selectedJoint) || null;
}

function getSelectedBone() {
  return bones.find((b) => b.id === selectedBone) || null;
}

function jointLabel(j) {
  return j.name + " (" + j.id + ")";
}

function boneLabel(b) {
  const a = joints.find((j) => j.id === b.from);
  const c = joints.find((j) => j.id === b.to);

  if (!a || !c) return b.id;

  return a.name + " → " + c.name + " (" + b.id + ")";
}

function getJoint2DScreenPosition(joint) {
  if (cameraView2D === "Side") {
    return { x: JOINT_ORIGIN_X + (Number.isFinite(joint.z) ? joint.z : 0), y: joint.y };
  }
  if (cameraView2D === "Back") {
    return { x: JOINT_ORIGIN_X - (joint.x - JOINT_ORIGIN_X), y: joint.y };
  }
  return { x: joint.x, y: joint.y };
}

function getEffect2DScreenPosition(effect) {
  const position = getEffectEditorPosition(effect);
  if (!position) return null;
  if (cameraView2D === "Side") return { x: JOINT_ORIGIN_X + position.z, y: position.y };
  if (cameraView2D === "Back") return { x: JOINT_ORIGIN_X - (position.x - JOINT_ORIGIN_X), y: position.y };
  return { x: position.x, y: position.y };
}

function findEffectAt(x, y) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const effect = effects[i];
    const point = getEffect2DScreenPosition(effect);
    // Give effects a generous selection radius, including when their centre
    // overlaps the smaller joint marker they are attached to.
    const previewDiameter = Math.max(10, Math.min(48, Number(effect.size || 1) * 18));
    const hitRadius = Math.max(23, previewDiameter * 0.95);
    if (point && dist(x, y, point.x, point.y) < hitRadius) return effect;
  }
  return null;
}

function findJointAt(x, y) {
  for (let i = joints.length - 1; i >= 0; i--) {
    const j = joints[i];

    const point = getJoint2DScreenPosition(j);
    if (dist(x, y, point.x, point.y) < 13) {
      return j;
    }
  }

  return null;
}

function findBoneAt(x, y) {
  let closest = null;
  let closestDistance = 10;

  for (const b of bones) {
    const a = joints.find((j) => j.id === b.from);
    const c = joints.find((j) => j.id === b.to);

    if (!a || !c) continue;

    const pa = getJoint2DScreenPosition(a);
    const pc = getJoint2DScreenPosition(c);
    const d = pointToSegmentDistance(x, y, pa.x, pa.y, pc.x, pc.y);

    if (d < closestDistance) {
      closestDistance = d;
      closest = b;
    }
  }

  return closest;
}

function pointToSegmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;

  if (dx === 0 && dy === 0) {
    return dist(px, py, x1, y1);
  }

  const t = constrain(
    ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy),
    0,
    1
  );

  const nearestX = x1 + t * dx;
  const nearestY = y1 + t * dy;

  return dist(px, py, nearestX, nearestY);
}

function deleteSelected() {
  // Use explicit null checks so every valid selected ID is handled consistently.
  if (selectedEffect !== null) {
    const effectExists = effects.some((effect) => effect.id === selectedEffect);
    if (!effectExists) {
      selectedEffect = null;
      syncProperties();
      return;
    }

    beginHistoryAction();
    effects = effects.filter((effect) => effect.id !== selectedEffect);
    selectedEffect = null;
    characterIsDirty = true;
    if (typeof refreshEffectSelect === "function") refreshEffectSelect();
    syncProperties();
    commitHistoryAction();
    return;
  }

  if (selectedBone !== null) {
    const boneExists = bones.some((bone) => bone.id === selectedBone);
    if (!boneExists) {
      selectedBone = null;
      syncProperties();
      return;
    }

    beginHistoryAction();
    bones = bones.filter((bone) => bone.id !== selectedBone);
    selectedBone = null;
    characterIsDirty = true;
    refreshBoneSelect();
    syncProperties();
    commitHistoryAction();
    return;
  }

  if (selectedJoint !== null) {
    const jointExists = joints.some((joint) => joint.id === selectedJoint);
    if (!jointExists) {
      selectedJoint = null;
      syncProperties();
      return;
    }

    beginHistoryAction();
    const deletedJointId = selectedJoint;
    joints = joints.filter((joint) => joint.id !== deletedJointId);
    bones = bones.filter((bone) => bone.from !== deletedJointId && bone.to !== deletedJointId);
    effects = effects.filter((effect) => effect.jointId !== deletedJointId);

    selectedJoint = null;
    connectStart = null;
    characterIsDirty = true;
    refreshJointSelect();
    refreshBoneSelect();
    if (typeof refreshEffectSelect === "function") refreshEffectSelect();
    syncProperties();
    commitHistoryAction();
  }
}
