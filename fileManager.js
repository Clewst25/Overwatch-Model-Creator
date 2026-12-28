// JSON export helpers.

function getCharacterData() {
  return {
    version: 4,
    settings: {
      extensionsEnabled: extensionsEnabled(),
    },
    joints: joints.map((j) => ({
      id: j.id,
      name: j.name,
      position: [j.x, j.y, Number.isFinite(j.z) ? j.z : 0],
    })),
    bones: bones.map((b) => ({
      id: b.id,
      from: b.from,
      to: b.to,
      beamType: b.beamType,
      color: b.color,
    })),
    effects: effects.map((effect) => ({
      id: effect.id,
      jointId: effect.jointId,
      effectType: effect.effectType,
      color: effect.color,
      size: effect.size,
      offset: { ...effect.offset },
    })),
    animation: {
      activeAnimationId,
      nextAnimationId,
      clips: animationClips.map((clip) => ({ id: clip.id, name: clip.name, trigger: normalizeAnimationTrigger(clip.trigger, animationClips.indexOf(clip)), priority: Number.isInteger(clip.priority) ? clip.priority : 0, interruptible: clip.interruptible !== false, playbackMode: getAnimationPlaybackMode(clip), frameDurationMs: Number.isFinite(clip.frameDurationMs) ? clip.frameDurationMs : DEFAULT_KEYFRAME_DURATION_MS, keyframes: clip.keyframes.map((frame) => ({
        id: frame.id,
        name: frame.name,
        pose: frame.pose.map((pose) => ({
          jointId: pose.jointId,
          x: pose.x,
          y: pose.y,
          z: Number.isFinite(pose.z) ? pose.z : 0,
        })),
      })) })),
      keyframes: animationKeyframes.map((frame) => ({ id: frame.id, name: frame.name, pose: frame.pose.map((pose) => ({ jointId: pose.jointId, x: pose.x, y: pose.y, z: Number.isFinite(pose.z) ? pose.z : 0 })) })),
    },
  };
}

function saveCharacter() {
  // Ask for a filename each time so downloaded characters are easy to identify.
  const enteredName = window.prompt(
    "Enter a filename for this character:",
    "stickman-character"
  );

  // Cancel should leave the editor and its unsaved state unchanged.
  if (enteredName === null) {
    statusMessage = "Save cancelled.";
    statusMessageUntil = frameCount + 180;
    return;
  }

  let baseName = enteredName.trim();
  baseName = baseName.replace(/[<>:"/\\|?*\x00-\x1F]/g, "_");
  baseName = baseName.replace(/\.json$/i, "").trim();

  if (!baseName) baseName = "character";
  const filename = baseName + ".json";

  saveJSON(getCharacterData(), filename);
  characterIsDirty = false;
  characterHasSavedCopy = true;
  statusMessage = "JSON saved as " + filename + ".";
  statusMessageUntil = frameCount + 180;
}

const QUICK_SAVE_KEY = "stickmanCreator.quickSave.v1";

function hasQuickSave() {
  try {
    return localStorage.getItem(QUICK_SAVE_KEY) !== null;
  } catch (error) {
    return false;
  }
}

function quickSaveCharacter() {
  try {
    localStorage.setItem(QUICK_SAVE_KEY, JSON.stringify(getCharacterData()));
    characterIsDirty = false;
    characterHasSavedCopy = true;
    statusMessage = "Quick save complete.";
    statusMessageUntil = frameCount + 180;
  } catch (error) {
    statusMessage = "Quick save failed. Export JSON to keep your changes.";
    statusMessageUntil = frameCount + 240;
    window.alert("Quick Save failed. Your browser may be blocking site storage or it may be full.\n\n" + error.message);
  }
}

function loadQuickSavedCharacter() {
  try {
    const savedText = localStorage.getItem(QUICK_SAVE_KEY);
    if (!savedText) return false;

    const character = validateCharacterData(JSON.parse(savedText));
    applyImportedCharacter(character);
    characterIsDirty = false;
    characterHasSavedCopy = true;
    statusMessage = "Quick-saved character restored.";
    statusMessageUntil = frameCount + 180;
    enterEditor();
    return true;
  } catch (error) {
    window.alert("Could not restore the quick-saved character: " + error.message);
    return false;
  }
}


function createJsonFileInput() {
  jsonFileInput = createElement("input");
  jsonFileInput.elt.type = "file";
  jsonFileInput.elt.accept = ".json,application/json";
  jsonFileInput.elt.style.display = "none";
  jsonFileInput.elt.addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const character = validateCharacterData(data);
        applyImportedCharacter(character);
        characterIsDirty = false;
        characterHasSavedCopy = true;
        enterEditor();
        statusMessage = "Character imported successfully.";
        statusMessageUntil = frameCount + 180;
      } catch (error) {
        window.alert("Could not import this JSON file: " + error.message);
      }
    };
    reader.onerror = () => window.alert("The selected file could not be read.");
    reader.readAsText(file);
  });
}

function validateCharacterData(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.joints) || !Array.isArray(data.bones)) {
    throw new Error("Expected a character file with joints and bones arrays.");
  }

  const importedJoints = [];
  const jointIds = new Set();
  for (let i = 0; i < data.joints.length; i++) {
    const source = data.joints[i];
    if (!source || typeof source.id !== "string" || !source.id.trim()) {
      throw new Error("Joint " + (i + 1) + " has no valid ID.");
    }
    if (jointIds.has(source.id)) throw new Error("Duplicate joint ID: " + source.id);
    if (typeof source.name !== "string") throw new Error("Joint " + source.id + " has an invalid name.");

    let x, y, z = 0;
    if (Array.isArray(source.position) && source.position.length >= 2) {
      x = Number(source.position[0]);
      y = Number(source.position[1]);
      if (source.position.length >= 3) z = Number(source.position[2]);
    } else {
      x = Number(source.x);
      y = Number(source.y);
      if (source.z !== undefined) z = Number(source.z);
    }
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new Error("Joint " + source.id + " has an invalid position.");

    jointIds.add(source.id);
    importedJoints.push({ id: source.id, name: source.name, x: constrainJointXTo2DView(x), y: constrainJointYTo2DView(y, canvasH), z });
  }

  const importedBones = [];
  const boneIds = new Set();
  const connections = new Set();
  for (let i = 0; i < data.bones.length; i++) {
    const source = data.bones[i];
    if (!source || typeof source.id !== "string" || !source.id.trim()) throw new Error("Bone " + (i + 1) + " has no valid ID.");
    if (boneIds.has(source.id)) throw new Error("Duplicate bone ID: " + source.id);
    if (!jointIds.has(source.from) || !jointIds.has(source.to) || source.from === source.to) throw new Error("Bone " + source.id + " refers to an invalid joint connection.");
    const pair = [source.from, source.to].sort().join("|");
    if (connections.has(pair)) throw new Error("Duplicate connection in bone " + source.id + ".");
    const beamType = typeof source.beamType === "string" ? source.beamType : "Good Beam";
    const allowedBeamTypes = standardBeamTypes.concat(extensionBeamTypes);
    if (!allowedBeamTypes.includes(beamType)) throw new Error("Unsupported beam type in bone " + source.id + ": " + beamType);
    const colorName = typeof source.color === "string" && workshopColors[source.color] ? source.color : "Blue";

    boneIds.add(source.id);
    connections.add(pair);
    importedBones.push({ id: source.id, from: source.from, to: source.to, beamType, color: colorName });
  }

  const importedEffects = [];
  const effectIds = new Set();
  const rawEffects = Array.isArray(data.effects) ? data.effects : [];
  for (let i = 0; i < rawEffects.length; i++) {
    const source = rawEffects[i];
    if (!source || typeof source.id !== "string" || !source.id.trim()) {
      throw new Error("Effect " + (i + 1) + " has no valid ID.");
    }
    if (effectIds.has(source.id)) throw new Error("Duplicate effect ID: " + source.id);
    if (typeof source.jointId !== "string" || !jointIds.has(source.jointId)) {
      throw new Error("Effect " + source.id + " refers to an unknown joint.");
    }
    const legacyEffectTypes = {
      "Good Orb": "Orb", "Bad Orb": "Orb",
      "Good Ring": "Ring", "Bad Ring": "Ring",
      "Good Bubble": "Sphere", "Bad Bubble": "Sphere",
    };
    const rawEffectType = typeof source.effectType === "string" ? source.effectType : "Sphere";
    const effectType = legacyEffectTypes[rawEffectType] || rawEffectType;
    if (!BASIC_EFFECT_TYPES.includes(effectType)) {
      throw new Error("Unsupported effect type in " + source.id + ": " + effectType);
    }
    const color = typeof source.color === "string" && workshopColors[source.color] ? source.color : "Blue";
    const size = source.size === undefined ? 1 : Number(source.size);
    const rawOffset = source.offset && typeof source.offset === "object" ? source.offset : {};
    const offset = {
      x: rawOffset.x === undefined ? 0 : Number(rawOffset.x),
      y: rawOffset.y === undefined ? 0 : Number(rawOffset.y),
      z: rawOffset.z === undefined ? 0 : Number(rawOffset.z),
    };
    if (!Number.isFinite(size) || size <= 0 || size > 100) {
      throw new Error("Effect " + source.id + " has an invalid size.");
    }
    if (![offset.x, offset.y, offset.z].every(Number.isFinite)) {
      throw new Error("Effect " + source.id + " has an invalid offset.");
    }
    effectIds.add(source.id);
    importedEffects.push({ id: source.id, jointId: source.jointId, effectType, color, size, offset });
  }

  const importedKeyframes = [];
  const keyframeIds = new Set();
  const rawKeyframes = data.animation && Array.isArray(data.animation.clips)
    ? data.animation.clips.flatMap((clip) => Array.isArray(clip.keyframes) ? clip.keyframes : [])
    : (data.animation && Array.isArray(data.animation.keyframes) ? data.animation.keyframes : []);

  for (let i = 0; i < rawKeyframes.length; i++) {
    const source = rawKeyframes[i];
    if (!source || !Number.isInteger(source.id) || source.id < 1) {
      throw new Error("Keyframe " + (i + 1) + " has an invalid ID.");
    }
    if (keyframeIds.has(source.id)) throw new Error("Duplicate keyframe ID: " + source.id);
    if (typeof source.name !== "string" || !Array.isArray(source.pose)) {
      throw new Error("Keyframe " + source.id + " has invalid data.");
    }

    const poseIds = new Set();
    const pose = [];
    for (const item of source.pose) {
      if (!item || typeof item.jointId !== "string" || !jointIds.has(item.jointId)) {
        throw new Error("Keyframe " + source.id + " refers to an unknown joint.");
      }
      if (poseIds.has(item.jointId)) throw new Error("Keyframe " + source.id + " contains a duplicate joint pose.");
      const x = Number(item.x), y = Number(item.y), z = item.z === undefined ? 0 : Number(item.z);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw new Error("Keyframe " + source.id + " contains an invalid position.");
      }
      poseIds.add(item.jointId);
      pose.push({ jointId: item.jointId, x, y, z });
    }
    keyframeIds.add(source.id);
    importedKeyframes.push({ id: source.id, name: source.name, durationMs: source.durationMs, pose });
  }

  return {
    joints: importedJoints,
    bones: importedBones,
    effects: importedEffects,
    extensionsEnabled: Boolean(data.settings && data.settings.extensionsEnabled),
    animationKeyframes: importedKeyframes,
    animationClips: data.animation && Array.isArray(data.animation.clips)
      ? data.animation.clips.map((clip, index) => ({
          id: Number.isInteger(clip.id) && clip.id > 0 ? clip.id : index + 1,
          name: typeof clip.name === "string" && clip.name.trim() ? clip.name : "Animation " + (index + 1),
          trigger: normalizeAnimationTrigger(clip.trigger, index),
          priority: Number.isInteger(clip.priority) && clip.priority >= 0 && clip.priority <= 100 ? clip.priority : 0,
          interruptible: clip.interruptible !== false,
          playbackMode: ["loop", "once", "onceThenIdle"].includes(clip.playbackMode) ? clip.playbackMode : defaultPlaybackModeForName(clip.name || "Animation " + (index + 1)),
          frameDurationMs: (() => { const legacy = (clip.keyframes || []).map((raw) => Number(raw.durationMs)).find(Number.isFinite); const value = clip.frameDurationMs === undefined ? (legacy === undefined ? DEFAULT_KEYFRAME_DURATION_MS : legacy) : Number(clip.frameDurationMs); return Number.isFinite(value) && value >= 32 && value <= 5000 ? value : DEFAULT_KEYFRAME_DURATION_MS; })(),
          keyframes: importedKeyframes.filter((frame) => (clip.keyframes || []).some((raw) => raw.id === frame.id)).map(({durationMs, ...frame}) => frame),
        }))
      : [{ id: 1, name: "Animation 1", keyframes: importedKeyframes }],
    activeAnimationId: data.animation && data.animation.activeAnimationId,
    nextAnimationId: data.animation && data.animation.nextAnimationId,
  };
}

function applyImportedCharacter(character) {
  stopAnimationPlayback(false);
  resetHistory();
  joints = character.joints;
  bones = character.bones;
  effects = character.effects || [];
  animationClips = character.animationClips || [{ id: 1, name: "Animation 1", keyframes: character.animationKeyframes || [] }];
  activeAnimationId = animationClips.some((clip) => clip.id === character.activeAnimationId) ? character.activeAnimationId : animationClips[0].id;
  nextAnimationId = Math.max(character.nextAnimationId || 1, ...animationClips.map((clip) => clip.id + 1));
  animationKeyframes = animationClips.find((clip) => clip.id === activeAnimationId).keyframes;
  nextKeyframeId = animationClips.reduce((highest, clip) => Math.max(highest, ...clip.keyframes.map((frame) => frame.id)), 0) + 1;
  selectedKeyframeId = animationKeyframes.length ? animationKeyframes[0].id : null;
  timelineStartIndex = 0;
  nextJointId = getNextNumericId(joints, "joint_");
  nextBoneId = getNextNumericId(bones, "bone_");
  nextEffectId = getNextNumericId(effects, "effect_");
  selectedJoint = joints.length ? joints[0].id : null;
  selectedBone = null;
  selectedEffect = null;
  connectMode = false;
  connectStart = null;
  extensionCheckbox.checked(character.extensionsEnabled);
  refreshJointSelect();
  refreshBoneSelect();
  if (typeof refreshEffectSelect === "function") refreshEffectSelect();
  rebuildBeamTypeOptions();
  syncProperties();
}

function getNextNumericId(items, prefix) {
  let highest = -1;
  for (const item of items) {
    const match = item.id.match(new RegExp("^" + prefix + "(\\d+)$"));
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return highest + 1;
}


