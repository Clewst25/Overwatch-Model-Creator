// Animation workspace state and keyframe operations.
// Keyframes store joint poses separately from the character's base skeleton.
let animationKeyframes = [];
let animationClips = [];
let activeAnimationId = null;
let nextAnimationId = 1;
let selectedKeyframeId = null;
let nextKeyframeId = 1;
let copiedKeyframeData = null;
let timelineStartIndex = 0;
let workspaceMode = "edit"; // "edit" or "animation"
let animationIsPlaying = false;
let animationPlaybackElapsedMs = 0;
let animationPlaybackLastTickMs = 0;
let animationPlaybackOriginalPose = null;
const DEFAULT_KEYFRAME_DURATION_MS = 144; // Stickman Cassidy walking/reload frame interval
const MIN_KEYFRAME_DURATION_MS = 32;
const MAX_KEYFRAME_DURATION_MS = 5000;

function defaultAnimationTrigger(index = 0) {
  return index === 0 ? { type: "default" } : { type: "none" };
}

const BUILTIN_TRIGGER_CONDITIONS = [
  "isMoving",
  "isJumping",
  "isCrouching",
  "isFiring",
  "isFiringSecondary",
  "isReloading",
  "isInAir",
  "isDead",
  "isMeleeing",
  "isUsingAbility1",
  "isUsingAbility2",
  "isUsingUltimate",
  "isEmoting",
  "buttonHeld",
];

const WORKSHOP_TRIGGER_BUTTONS = [
  "primaryFire",
  "secondaryFire",
  "jump",
  "crouch",
  "interact",
  "reload",
  "melee",
  "ability1",
  "ability2",
  "ultimate",
];

function normalizeAnimationTrigger(trigger, index = 0) {
  if (!trigger || typeof trigger !== "object") return defaultAnimationTrigger(index);
  if (["default", "none"].includes(trigger.type)) return { type: trigger.type };
  if (trigger.type === "builtin") {
    const legacyMap = { usingAbility: "buttonHeld"};
    const rawCondition = legacyMap[trigger.condition] || trigger.condition;
    const condition = BUILTIN_TRIGGER_CONDITIONS.includes(rawCondition) ? rawCondition : "isMoving";
const button = WORKSHOP_TRIGGER_BUTTONS.includes(trigger.button)
      ? trigger.button
      : trigger.condition === "usingAbility" && ["ability1", "ability2", "ultimate"].includes(trigger.ability)
        ? trigger.ability
        : trigger.condition === "melee"
          ? "melee"
          : "jump";
    return { type: "builtin", condition, button };
  }
  if (trigger.type === "custom") {
    return { type: "custom", expression: String(trigger.expression || "").slice(0, 2000) };
  }
  return defaultAnimationTrigger(index);
}

function configureActiveAnimationTrigger() {
  const clip = getActiveAnimation();
  if (!clip || animationIsPlaying) return;
  const current = normalizeAnimationTrigger(clip.trigger, animationClips.indexOf(clip));
  const choices = ["none", "default", "builtin", "custom"];
  const type = window.prompt("Trigger type: none, default, builtin, or custom", current.type);
  if (type === null) return;
  if (!choices.includes(type.trim().toLowerCase())) { window.alert("Choose none, default, builtin, or custom."); return; }
  const next = { type: type.trim().toLowerCase() };
  if (next.type === "builtin") {
    const condition = window.prompt(
      "Built-in condition: " + BUILTIN_TRIGGER_CONDITIONS.join(", "),
      current.type === "builtin" ? current.condition : "isMoving"
    );
    if (condition === null) return;
    if (!BUILTIN_TRIGGER_CONDITIONS.includes(condition.trim())) { window.alert("Unknown built-in condition."); return; }
    next.condition = condition.trim();
        if (["buttonHeld"].includes(next.condition)) {
      const button = window.prompt(
        "Button: " + WORKSHOP_TRIGGER_BUTTONS.join(", "),
        current.button || "jump"
      );
      if (button === null) return;
      if (!WORKSHOP_TRIGGER_BUTTONS.includes(button.trim())) {
        window.alert("Unknown button.");
        return;
      }
      next.button = button.trim();
    }
  } else if (next.type === "custom") {
    const expression = window.prompt(
      "Workshop condition (supports && / || or variables like Event Player.CustomFlag == True):", current.type === "custom" && current.expression ? current.expression : "Is Moving(Event Player) == True &&  Event Player.CanMoveAnim == True");
    if (expression === null) return;
    if (!expression.trim()) { window.alert("Custom condition cannot be empty."); return; }
    next.expression = expression.trim();
  }
  beginHistoryAction();
  if (next.type === "default") {
    animationClips.forEach((item) => { if (item.id !== clip.id && normalizeAnimationTrigger(item.trigger, 1).type === "default") item.trigger = { type: "none" }; });
  }
  clip.trigger = next;
  commitHistoryAction();
  statusMessage = clip.name + " trigger updated.";
  statusMessageUntil = frameCount + 150;
}

function configureActiveAnimationPriority() {
  const clip = getActiveAnimation();
  if (!clip || animationIsPlaying) return;
  const value = window.prompt("Animation priority (0–100):", String(Number.isInteger(clip.priority) ? clip.priority : 0));
  if (value === null) return;
  const priority = Number(value);
  if (!Number.isInteger(priority) || priority < 0 || priority > 100) { window.alert("Priority must be a whole number from 0 to 100."); return; }
  beginHistoryAction(); clip.priority = priority; commitHistoryAction();
}

function toggleActiveAnimationInterruptible() {
  const clip = getActiveAnimation();
  if (!clip || animationIsPlaying) return;
  beginHistoryAction(); clip.interruptible = clip.interruptible === false; commitHistoryAction();
  statusMessage = clip.name + (clip.interruptible ? " can be interrupted." : " cannot be interrupted.");
  statusMessageUntil = frameCount + 150;
}

function resetAnimationData() {
  stopAnimationPlayback(false);
  nextAnimationId = 2;
  animationClips = [{ id: 1, name: "Animation 1", trigger: { type: "default" }, priority: 0, interruptible: true, frameDurationMs: DEFAULT_KEYFRAME_DURATION_MS, keyframes: []}];
  activeAnimationId = animationClips[0].id;
  animationKeyframes = animationClips[0].keyframes;
  selectedKeyframeId = null;
  nextKeyframeId = 1;
  copiedKeyframeData = null;
  timelineStartIndex = 0;
}

function cloneKeyframes(frames) {
  return (frames || []).map((frame) => ({ ...frame, pose: frame.pose.map((pose) => ({ ...pose })) }));
}

function syncActiveAnimation() {
  const clip = animationClips.find((item) => item.id === activeAnimationId);
  if (clip) clip.keyframes = animationKeyframes;
}

function selectAnimationByOffset(offset) {
  if (animationIsPlaying) stopAnimationPlayback(true);
  syncActiveAnimation();
  if (animationClips.length < 2) return;
  let index = animationClips.findIndex((item) => item.id === activeAnimationId);
  index = (index + offset + animationClips.length) % animationClips.length;
  activeAnimationId = animationClips[index].id;
  animationKeyframes = animationClips[index].keyframes;
  selectedKeyframeId = animationKeyframes.length ? animationKeyframes[0].id : null;
  timelineStartIndex = 0;
  copiedKeyframeData = null;
  statusMessage = "Selected animation: " + animationClips[index].name + ".";
  statusMessageUntil = frameCount + 150;
}

function createAnimationClip() {
  if (animationIsPlaying) stopAnimationPlayback(true);
  syncActiveAnimation();
  const name = window.prompt("Name for the new animation:", "Animation " + (animationClips.length + 1));
  if (name === null) return;
  const cleanName = name.trim();
  if (!cleanName) { window.alert("Animation name cannot be empty."); return; }
  beginHistoryAction();
  const clip = { id: nextAnimationId++, name: cleanName, trigger: { type: "none" }, priority: 0, interruptible: true, playbackMode: defaultPlaybackModeForName(cleanName), frameDurationMs: DEFAULT_KEYFRAME_DURATION_MS, keyframes: [] };
  animationClips.push(clip);
  activeAnimationId = clip.id;
  animationKeyframes = clip.keyframes;
  selectedKeyframeId = null;
  timelineStartIndex = 0;
  copiedKeyframeData = null;
  commitHistoryAction();
  statusMessage = "Created animation: " + cleanName + ".";
  statusMessageUntil = frameCount + 150;
}

function renameActiveAnimation() {
  const clip = animationClips.find((item) => item.id === activeAnimationId);
  if (!clip) return;
  const name = window.prompt("Rename animation:", clip.name);
  if (name === null) return;
  if (!name.trim()) { window.alert("Animation name cannot be empty."); return; }
  beginHistoryAction();
  clip.name = name.trim();
  commitHistoryAction();
  statusMessage = "Animation renamed to " + clip.name + ".";
  statusMessageUntil = frameCount + 150;
}

function deleteActiveAnimation() {
  if (animationClips.length <= 1) {
    statusMessage = "Keep at least one animation in the project.";
    statusMessageUntil = frameCount + 150;
    return;
  }
  const clip = animationClips.find((item) => item.id === activeAnimationId);
  if (!clip || !window.confirm("Delete animation '" + clip.name + "' and all its keyframes?")) return;
  if (animationIsPlaying) stopAnimationPlayback(true);
  syncActiveAnimation();
  beginHistoryAction();
  const index = animationClips.findIndex((item) => item.id === activeAnimationId);
  animationClips.splice(index, 1);
  const replacement = animationClips[Math.max(0, index - 1)];
  activeAnimationId = replacement.id;
  animationKeyframes = replacement.keyframes;
  selectedKeyframeId = animationKeyframes.length ? animationKeyframes[0].id : null;
  timelineStartIndex = 0;
  copiedKeyframeData = null;
  commitHistoryAction();
  statusMessage = "Animation deleted. Selected " + replacement.name + ".";
  statusMessageUntil = frameCount + 150;
}

function getActiveAnimation() {
  return animationClips.find((item) => item.id === activeAnimationId) || null;
}

function defaultPlaybackModeForName(name) {
  const normalized = String(name || "").trim().toLowerCase();
  if (normalized === "idle" || normalized === "walk") return "loop";
  if (normalized === "jump" || normalized === "reload") return "onceThenIdle";
  if (normalized === "melee" || normalized === "death") return "once";
  return "loop";
}

function getAnimationPlaybackMode(clip = getActiveAnimation()) {
  return clip && ["loop", "once", "onceThenIdle"].includes(clip.playbackMode)
    ? clip.playbackMode : defaultPlaybackModeForName(clip ? clip.name : "");
}

function cycleAnimationPlaybackMode() {
  if (animationIsPlaying) stopAnimationPlayback(true);
  const clip = getActiveAnimation();
  if (!clip) return;
  const modes = ["loop", "once", "onceThenIdle"];
  beginHistoryAction();
  clip.playbackMode = modes[(modes.indexOf(getAnimationPlaybackMode(clip)) + 1) % modes.length];
  commitHistoryAction();
  const label = { loop: "Loop", once: "Once", onceThenIdle: "Once → Idle" }[clip.playbackMode];
  statusMessage = clip.name + " playback mode: " + label + ".";
  statusMessageUntil = frameCount + 150;
}

function seedExampleAnimations() {
  const basePose = joints.map((joint) => ({ jointId: joint.id, x: joint.x, y: joint.y, z: joint.z || 0 }));
  const poseVariant = (offsets) => basePose.map((pose) => {
    const joint = joints.find((item) => item.id === pose.jointId);
    const delta = offsets[joint ? joint.name : ""] || [0, 0, 0];
    return { jointId: pose.jointId, x: pose.x + delta[0], y: pose.y + delta[1], z: pose.z + (delta[2] || 0) };
  });
  const definitions = [
    {
      name: "Idle",
      poses: [
        { "Chest": [0, 0, 1], "Head": [0, 0, 1] },
        { "Chest": [0, -2, -1], "Head": [0, -2, -1], "Left hand": [0, -2, 1], "Right hand": [0, -2, 1] }
      ]
    },
    {
      name: "Walk",
      poses: [
        { "Left shoulder": [0, -5, 0], "Right shoulder": [0, 5, 0], "Left elbow": [0, -4, 0], "Right elbow": [0, 4, 0], "Left hand": [0, -4, 7], "Right hand": [0, 4, -7], "Left knee": [0, -10, -4], "Right knee": [0, 10, 4], "Left foot": [0, -12, -8], "Right foot": [0, 12, 8] },
        { "Left shoulder": [0, 5, 0], "Right shoulder": [0, -5, 0], "Left elbow": [0, 4, 0], "Right elbow": [0, -4, 0], "Left hand": [0, 4, -7], "Right hand": [0, -4, 7], "Left knee": [0, 10, 4], "Right knee": [0, -10, -4], "Left foot": [0, 12, 8], "Right foot": [0, -12, -8] }
      ]
    },
    {
      name: "Jump",
      poses: [
        { "Chest": [0, 0, 2], "Head": [0, 0, 2] },
        { "Chest": [0, 0, 8], "Head": [0, 0, 6], "Left shoulder": [-8, -15, 0], "Right shoulder": [8, -15, 0], "Left elbow": [-12, -22, 0], "Right elbow": [12, -22, 0], "Left hand": [-18, -28, 12], "Right hand": [18, -28, 12], "Left knee": [-8, -18, 0], "Right knee": [8, -18, 0], "Left foot": [-12, -28, -8], "Right foot": [12, -28, -8] }
      ]
    },
    {
      name: "Reload",
      poses: [
        {},
        { "Right shoulder": [-8, 12, 0], "Right elbow": [-20, -12, 8], "Right hand": [-24, -24, 18], "Left shoulder": [5, 8, 0], "Left elbow": [12, -10, 0], "Left hand": [8, -22, 8] },
        { "Right shoulder": [-5, 8, 0], "Right elbow": [-12, -20, 12], "Right hand": [-15, -30, 24], "Left shoulder": [2, 5, 0], "Left elbow": [8, -15, 0], "Left hand": [5, -28, 12] },
        { "Right hand": [0, 0, 4], "Left hand": [0, 0, 2] }
      ]
    },
    {
      name: "Melee",
      poses: [
        {},
        { "Chest": [0, 0, -2], "Right shoulder": [-12, -10, 0], "Right elbow": [-18, -8, -6], "Right hand": [-28, -5, -12], "Left shoulder": [4, 4, 0], "Left elbow": [4, 10, 0], "Left hand": [0, 14, 0] },
        { "Right shoulder": [20, -12, 0], "Right elbow": [28, -20, 18], "Right hand": [42, -25, 32], "Chest": [8, -3, 10], "Hip": [5, 0, 4], "Left shoulder": [-4, 2, 0], "Left hand": [-4, 8, 0] },
        { "Right shoulder": [8, -4, 0], "Right elbow": [10, -6, 8], "Right hand": [12, -8, 16], "Chest": [3, 0, 5] },
        {}
      ]
    },
    {
      name: "Death",
      poses: [
        {},
        { "Chest": [0, 8, -4], "Head": [0, 8, -4], "Left shoulder": [-8, 8, 0], "Right shoulder": [8, 8, 0], "Left elbow": [-8, 12, 0], "Right elbow": [8, 12, 0], "Left hand": [0, 0, -5], "Right hand": [0, 0, -5], "Left knee": [-5, 12, 0], "Right knee": [5, 12, 0] },
        { "Chest": [0, 22, -12], "Head": [0, 28, -10], "Hip": [0, 15, -6], "Left shoulder": [-18, 18, 0], "Right shoulder": [18, 18, 0], "Left elbow": [-25, 25, 0], "Right elbow": [25, 25, 0], "Left hand": [-30, 28, -12], "Right hand": [30, 28, -12], "Left knee": [-12, 20, 0], "Right knee": [12, 20, 0], "Left foot": [-18, 25, 0], "Right foot": [18, 25, 0] },
        { "Chest": [0, 28, -16], "Head": [0, 35, -14], "Hip": [0, 20, -8], "Left shoulder": [-22, 24, 0], "Right shoulder": [22, 24, 0], "Left elbow": [-30, 30, 0], "Right elbow": [30, 30, 0], "Left hand": [-35, 34, -16], "Right hand": [35, 34, -16], "Left knee": [-18, 28, 0], "Right knee": [18, 28, 0], "Left foot": [-24, 34, 5], "Right foot": [24, 34, 5] }
      ]
    },
    // A looping, upbeat emote inspired by the familiar Fortnite default-dance feel:
    // alternating side steps, torso/hip sways, and broad crossing arm swings.
    {
      name: "Dance (Emote)",
      poses: [
        {},
        { "Hip": [8, 0, 4], "Chest": [5, -3, 8], "Head": [5, -5, 0], "Left shoulder": [14, -8, 0], "Left elbow": [24, -15, 0], "Left hand": [34, -10, 14], "Right shoulder": [-8, 5, 0], "Right elbow": [-14, -2, 0], "Right hand": [-18, -8, -6], "Left knee": [-7, -2, 0], "Right knee": [7, 2, 0], "Left foot": [-8, 0, -5], "Right foot": [8, 0, 5] },
        { "Hip": [12, 0, 8], "Chest": [8, 0, 12], "Head": [8, 2, 0], "Left shoulder": [20, 8, 0], "Left elbow": [30, 3, 0], "Left hand": [18, -8, 18], "Right shoulder": [-18, -12, 0], "Right elbow": [-28, -20, 0], "Right hand": [-34, -22, -12], "Left knee": [-10, 0, 0], "Right knee": [10, -3, 0], "Left foot": [0, 0, -8], "Right foot": [0, 0, 8] },
        { "Hip": [4, 0, 3], "Chest": [2, -4, 6], "Head": [2, -6, 0], "Left shoulder": [8, 12, 0], "Left elbow": [18, 18, 0], "Left hand": [28, 8, 10], "Right shoulder": [-18, 5, 0], "Right elbow": [-30, -8, 0], "Right hand": [-38, -16, -16], "Left knee": [-5, -3, 0], "Right knee": [5, 3, 0], "Left foot": [-5, 0, -4], "Right foot": [5, 0, 4] },
        { "Hip": [-8, 0, -4], "Chest": [-5, -3, -8], "Head": [-5, -5, 0], "Right shoulder": [-14, -8, 0], "Right elbow": [-24, -15, 0], "Right hand": [-34, -10, 14], "Left shoulder": [8, 5, 0], "Left elbow": [14, -2, 0], "Left hand": [18, -8, -6], "Left knee": [7, 2, 0], "Right knee": [-7, -2, 0], "Left foot": [-8, 0, 5], "Right foot": [8, 0, -5] },
        { "Hip": [-12, 0, -8], "Chest": [-8, 0, -12], "Head": [-8, 2, 0], "Right shoulder": [-20, 8, 0], "Right elbow": [-30, 3, 0], "Right hand": [-18, -8, 18], "Left shoulder": [18, -12, 0], "Left elbow": [28, -20, 0], "Left hand": [34, -22, -12], "Left knee": [10, -3, 0], "Right knee": [-10, 0, 0], "Left foot": [0, 0, 8], "Right foot": [0, 0, -8] },
        { "Hip": [-4, 0, -3], "Chest": [-2, -4, -6], "Head": [-2, -6, 0], "Right shoulder": [-8, 12, 0], "Right elbow": [-18, 18, 0], "Right hand": [-28, 8, 10], "Left shoulder": [18, 5, 0], "Left elbow": [30, -8, 0], "Left hand": [38, -16, -16], "Left knee": [5, 3, 0], "Right knee": [-5, -3, 0], "Left foot": [-5, 0, 4], "Right foot": [5, 0, -4] },
        { "Hip": [0, 0, 0], "Chest": [0, -2, 2], "Head": [0, -3, 0], "Left shoulder": [4, -4, 0], "Left elbow": [8, -8, 0], "Left hand": [12, -4, 4], "Right shoulder": [-4, -4, 0], "Right elbow": [-8, -8, 0], "Right hand": [-12, -4, 4], "Left knee": [-3, 0, 0], "Right knee": [3, 0, 0] }
      ]
    }
  ];


  const exampleTriggers = {
    "Idle": { trigger: { type: "default" }, priority: 0 },
    "Walk": { trigger: { type: "builtin", condition: "isMoving" }, priority: 10 },
    "Jump": { trigger: { type: "builtin", condition: "isJumping" }, priority: 20 },
    "Reload": { trigger: { type: "builtin", condition: "isReloading",}, priority: 30 },
    "Melee": { trigger: { type: "builtin", condition: "isMeleeing" }, priority: 40 },
    "Death": { trigger: { type: "builtin", condition: "isDead" }, priority: 100 },
    "Dance (Emote)": { trigger: { type: "builtin", condition: "isEmoting" }, priority: 50 }
  };

  animationClips = definitions.map((definition, clipIndex) => ({
    id: clipIndex + 1,
    name: definition.name,
    trigger: exampleTriggers[definition.name].trigger,
    priority: exampleTriggers[definition.name].priority,
    interruptible: true,
    playbackMode: defaultPlaybackModeForName(definition.name),
    frameDurationMs: definition.name === "Jump" || definition.name === "Melee" ? 64 :
      definition.name === "Dance (Emote)" ? 120 :
      definition.name === "Death" ? 128 : DEFAULT_KEYFRAME_DURATION_MS,
    keyframes: definition.poses.map((offsets, frameIndex) => ({
      id: nextKeyframeId++,
      name: "Frame " + (frameIndex + 1),
      pose: poseVariant(offsets),
    })),
  }));
  nextAnimationId = animationClips.length + 1;
  activeAnimationId = animationClips[0].id;
  animationKeyframes = animationClips[0].keyframes;
  selectedKeyframeId = animationKeyframes[0].id;
  timelineStartIndex = 0;
}

function renumberKeyframeNames() {
  animationKeyframes.forEach((frame, index) => {
    frame.name = "Frame " + (index + 1);
  });
}

function recordAnimationKeyframe() {
  beginHistoryAction();
  const keyframe = {
    id: nextKeyframeId++,
    name: "Frame " + (animationKeyframes.length + 1),
    pose: joints.map((joint) => ({
      jointId: joint.id,
      x: joint.x,
      y: joint.y,
      z: Number.isFinite(joint.z) ? joint.z : 0,
    })),
  };
  animationKeyframes.push(keyframe);
  selectedKeyframeId = keyframe.id;
  timelineStartIndex = Math.max(0, animationKeyframes.length - 5);
  statusMessage = keyframe.name + " recorded.";
  statusMessageUntil = frameCount + 180;
  commitHistoryAction();
}

function getSelectedKeyframe() {
  return animationKeyframes.find((frame) => frame.id === selectedKeyframeId) || null;
}

function applySelectedKeyframe() {
  const keyframe = getSelectedKeyframe();
  if (!keyframe) return;
  const poseByJointId = new Map(keyframe.pose.map((pose) => [pose.jointId, pose]));
  beginHistoryAction();
  for (const joint of joints) {
    const pose = poseByJointId.get(joint.id);
    if (!pose) continue;
    joint.x = pose.x;
    joint.y = pose.y;
    joint.z = pose.z;
  }
  commitHistoryAction();
  syncProperties();
  if (typeof threeLastCharacterSignature !== "undefined") threeLastCharacterSignature = "";
  statusMessage = keyframe.name + " applied.";
  statusMessageUntil = frameCount + 180;
}

function deleteSelectedKeyframe() {
  if (!selectedKeyframeId) return;
  const index = animationKeyframes.findIndex((frame) => frame.id === selectedKeyframeId);
  if (index < 0) return;
  beginHistoryAction();
  const removed = animationKeyframes.splice(index, 1)[0];
  renumberKeyframeNames();
  selectedKeyframeId = animationKeyframes.length
    ? animationKeyframes[Math.min(index, animationKeyframes.length - 1)].id
    : null;
  timelineStartIndex = Math.min(timelineStartIndex, Math.max(0, animationKeyframes.length - 5));
  statusMessage = removed.name + " deleted.";
  statusMessageUntil = frameCount + 180;
  commitHistoryAction();
}

function copySelectedKeyframe() {
  const frame = getSelectedKeyframe();
  if (!frame) {
    statusMessage = "Select a keyframe to copy.";
    statusMessageUntil = frameCount + 120;
    return;
  }
  copiedKeyframeData = {
    pose: frame.pose.map((pose) => ({ ...pose })),
  };
  statusMessage = frame.name + " copied. Select Paste to add a copy.";
  statusMessageUntil = frameCount + 150;
}

function insertKeyframeCopy(source, actionLabel) {
  if (!source || animationIsPlaying) {
    if (animationIsPlaying) {
      statusMessage = "Pause playback before adding keyframes.";
      statusMessageUntil = frameCount + 120;
    }
    return;
  }
  const selectedIndex = animationKeyframes.findIndex((frame) => frame.id === selectedKeyframeId);
  const newFrame = {
    id: nextKeyframeId++,
    name: "Frame " + (animationKeyframes.length + 1),
    pose: source.pose.map((pose) => ({ ...pose })),
  };
  beginHistoryAction();
  const insertAt = selectedIndex >= 0 ? selectedIndex + 1 : animationKeyframes.length;
  animationKeyframes.splice(insertAt, 0, newFrame);
  renumberKeyframeNames();
  selectedKeyframeId = newFrame.id;
  const visibleFrames = 5;
  timelineStartIndex = Math.max(0, Math.min(insertAt, animationKeyframes.length - visibleFrames));
  commitHistoryAction();
  statusMessage = "Frame " + (insertAt + 1) + " " + actionLabel + ".";
  statusMessageUntil = frameCount + 150;
}

function duplicateSelectedKeyframe() {
  const frame = getSelectedKeyframe();
  if (!frame) {
    statusMessage = "Select a keyframe to duplicate.";
    statusMessageUntil = frameCount + 120;
    return;
  }
  insertKeyframeCopy(frame, "duplicated");
}

function pasteCopiedKeyframe() {
  if (!copiedKeyframeData) {
    statusMessage = "Copy a keyframe before pasting.";
    statusMessageUntil = frameCount + 120;
    return;
  }
  insertKeyframeCopy(copiedKeyframeData, "pasted");
}

function interpolatePose(fromPose, toPose, t) {
  const fromById = new Map((fromPose || []).map((pose) => [pose.jointId, pose]));
  const toById = new Map((toPose || []).map((pose) => [pose.jointId, pose]));
  const jointIds = new Set([...fromById.keys(), ...toById.keys()]);
  const blended = [];

  for (const jointId of jointIds) {
    const a = fromById.get(jointId);
    const b = toById.get(jointId);
    const az = a && Number.isFinite(a.z) ? a.z : 0;
    const bz = b && Number.isFinite(b.z) ? b.z : 0;

    if (a && b) {
      blended.push({
        jointId,
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: az + (bz - az) * t,
      });
    } else if (a || b) {
      const fallback = a || b;
      blended.push({
        jointId,
        x: fallback.x,
        y: fallback.y,
        z: Number.isFinite(fallback.z) ? fallback.z : 0,
      });
    }
  }

  return blended;
}

function insertTweenFrames(count = 1) {
  if (animationIsPlaying) {
    statusMessage = "Pause playback before inserting tween frames.";
    statusMessageUntil = frameCount + 120;
    return;
  }

  const steps = Math.max(1, Math.min(20, Math.floor(Number(count) || 1)));
  const selectedIndex = animationKeyframes.findIndex((frame) => frame.id === selectedKeyframeId);

  if (selectedIndex < 0 || selectedIndex >= animationKeyframes.length - 1) {
    statusMessage = "Select a frame that has a following frame to tween into.";
    statusMessageUntil = frameCount + 150;
    return;
  }

  const startFrame = animationKeyframes[selectedIndex];
  const endFrame = animationKeyframes[selectedIndex + 1];
  const tweenFrames = [];

  for (let i = 1; i <= steps; i++) {
    const t = i / (steps + 1);
    tweenFrames.push({
      id: nextKeyframeId++,
      name: "Frame " + (animationKeyframes.length + i),
      pose: interpolatePose(startFrame.pose, endFrame.pose, t),
    });
  }

  beginHistoryAction();
  animationKeyframes.splice(selectedIndex + 1, 0, ...tweenFrames);
  renumberKeyframeNames();
  const lastInserted = tweenFrames[tweenFrames.length - 1];
  selectedKeyframeId = lastInserted ? lastInserted.id : selectedKeyframeId;
  const visibleFrames = 5;
  timelineStartIndex = Math.max(
    0,
    Math.min(selectedIndex + steps, animationKeyframes.length - visibleFrames)
  );
  commitHistoryAction();

  statusMessage =
    "Inserted " +
    steps +
    " tween frame" +
    (steps === 1 ? "" : "s") +
    " between Frame " +
    (selectedIndex + 1) +
    " and Frame " +
    (selectedIndex + steps + 2) +
    ".";
  statusMessageUntil = frameCount + 180;
}

// Playback interpolates linearly between the recorded poses in timeline order.
// Playback pose updates are temporary and do not create undo-history entries.
function playAnimation() {
  if (animationKeyframes.length < 2) {
    statusMessage = "Record at least two keyframes to play an animation.";
    statusMessageUntil = frameCount + 180;
    return;
  }
  if (animationIsPlaying) {
    animationIsPlaying = false;
    statusMessage = "Playback paused.";
    statusMessageUntil = frameCount + 120;
    return;
  }
  if (!animationPlaybackOriginalPose) {
    animationPlaybackOriginalPose = joints.map((joint) => ({
      jointId: joint.id, x: joint.x, y: joint.y,
      z: Number.isFinite(joint.z) ? joint.z : 0,
    }));
  }
  animationPlaybackLastTickMs = millis();
  animationIsPlaying = true;
  statusMessage = "Animation playing. Each Clip uses its own frame duration.";
  statusMessageUntil = frameCount + 180;
}

function stopAnimationPlayback(restorePose = true) {
  animationIsPlaying = false;
  animationPlaybackElapsedMs = 0;
  animationPlaybackLastTickMs = 0;
  if (restorePose && animationPlaybackOriginalPose) {
    const originalById = new Map(animationPlaybackOriginalPose.map((pose) => [pose.jointId, pose]));
    for (const joint of joints) {
      const pose = originalById.get(joint.id);
      if (!pose) continue;
      joint.x = pose.x; joint.y = pose.y; joint.z = pose.z;
    }
    if (typeof threeLastCharacterSignature !== "undefined") threeLastCharacterSignature = "";
    syncProperties();
  }
  animationPlaybackOriginalPose = null;
}

function adjustActiveAnimationDuration(direction, stepMs = 16) {
  const clip = getActiveAnimation();
  if (!clip) return;
  if (animationIsPlaying) {
    statusMessage = "Pause playback before changing animation timing.";
    statusMessageUntil = frameCount + 120;
    return;
  }
  beginHistoryAction();
  const current = Number.isFinite(clip.frameDurationMs) ? clip.frameDurationMs : DEFAULT_KEYFRAME_DURATION_MS;
  clip.frameDurationMs = Math.max(MIN_KEYFRAME_DURATION_MS, Math.min(MAX_KEYFRAME_DURATION_MS, current + direction * stepMs));
  commitHistoryAction();
  statusMessage = clip.name + " frame duration: " + clip.frameDurationMs + " ms.";
  statusMessageUntil = frameCount + 120;
}

function updateAnimationPlayback() {
  if (!animationIsPlaying || animationKeyframes.length < 2) return;
  const now = millis();
  animationPlaybackElapsedMs += Math.max(0, now - animationPlaybackLastTickMs);
  animationPlaybackLastTickMs = now;

  const segmentCount = animationKeyframes.length;
  const activeClip = getActiveAnimation();
  const playbackMode = getAnimationPlaybackMode(activeClip);
  // All frame transitions in an animation use its single clip-level duration.
  const frameDuration = Math.max(MIN_KEYFRAME_DURATION_MS, Math.min(
    MAX_KEYFRAME_DURATION_MS,
    Number.isFinite(activeClip && activeClip.frameDurationMs) ? activeClip.frameDurationMs : DEFAULT_KEYFRAME_DURATION_MS
  ));
  const durations = animationKeyframes.map(() => frameDuration);
  const totalDuration = segmentCount * frameDuration;
  if (playbackMode !== "loop" && animationPlaybackElapsedMs >= totalDuration) {
    const lastFrame = animationKeyframes[animationKeyframes.length - 1];
    const lastById = new Map(lastFrame.pose.map((pose) => [pose.jointId, pose]));
    for (const joint of joints) {
      const pose = lastById.get(joint.id);
      if (pose) { joint.x = pose.x; joint.y = pose.y; joint.z = pose.z; }
    }
    const returnToIdle = playbackMode === "onceThenIdle";
    stopAnimationPlayback(returnToIdle);
    statusMessage = returnToIdle ? "Animation finished; returned to starting pose." : "Animation finished.";
    statusMessageUntil = frameCount + 150;
    if (typeof threeLastCharacterSignature !== "undefined") threeLastCharacterSignature = "";
    return;
  }
  if (playbackMode === "loop") animationPlaybackElapsedMs %= totalDuration;
  let remaining = animationPlaybackElapsedMs;
  let segmentIndex = 0;
  while (segmentIndex < segmentCount - 1 && remaining >= durations[segmentIndex]) {
    remaining -= durations[segmentIndex];
    segmentIndex++;
  }
  const t = Math.min(1, remaining / durations[segmentIndex]);
  const fromFrame = animationKeyframes[segmentIndex];
  const toFrame = playbackMode === "loop"
    ? animationKeyframes[(segmentIndex + 1) % animationKeyframes.length]
    : animationKeyframes[Math.min(segmentIndex + 1, animationKeyframes.length - 1)];
  const fromById = new Map(fromFrame.pose.map((pose) => [pose.jointId, pose]));
  const toById = new Map(toFrame.pose.map((pose) => [pose.jointId, pose]));

  for (const joint of joints) {
    const from = fromById.get(joint.id);
    const to = toById.get(joint.id);
    if (from && to) {
      joint.x = from.x + (to.x - from.x) * t;
      joint.y = from.y + (to.y - from.y) * t;
      joint.z = from.z + (to.z - from.z) * t;
    } else if (from || to) {
      const pose = from || to;
      joint.x = pose.x; joint.y = pose.y; joint.z = pose.z;
    }
  }
  if (typeof threeLastCharacterSignature !== "undefined") threeLastCharacterSignature = "";
}