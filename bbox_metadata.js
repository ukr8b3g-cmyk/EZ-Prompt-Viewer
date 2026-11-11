/* Read saved BBox inputs without executing ComfyUI nodes or guessing prompt text. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BBoxMetadata = api;
})(globalThis, function () {
  'use strict';

  const colors = ['red', 'blue', 'yellow', 'green', 'magenta', 'cyan', 'orange'];
  const kreaColors = colors.slice(0, 5);
  const canvasWidgets = ['width', 'height', 'preset', 'layout_data', 'camera_data', 'grid_mode', 'ui_language', 'camera_set_data', 'canvas_preset_data'];
  const promptWidgets = ['scene', 'background', ...kreaColors.map(color => `${color}_prompt`),
    ...kreaColors.map(color => `${color}_type`), 'prompt_ui_data',
    ...kreaColors.map(color => `${color}_framing`), ...kreaColors.map(color => `${color}_angle`)];
  const effectWidgets = ['prompt_in', 'enable_effect', 'category', 'preset', 'mode', 'custom_preset', 'style_boost'];
  const widgets = {
    Krea2ElementFramingV1Canvas: canvasWidgets,
    Krea2ElementFramingV1Prompt: promptWidgets,
    Krea2ElementJSONExportV1: ['bbox_mode', 'output_format', 'output_mode', 'skip_empty', 'auto_position_hint'],
    Krea2BBOXPromptEffect: effectWidgets,
    Krea2BackgroundEffect: effectWidgets,
    Krea2BBOXPoseGestureInjectorV1: ['enable_pose_preset', 'target_slot', 'human_type', 'base_pose_preset', 'arm_preset',
      'right_hand_preset', 'left_hand_preset', 'torso_preset', 'gaze_preset', 'head_preset', 'lower_body_preset',
      'sitting_lying_preset', 'performance_preset', 'pair_preset', 'strength', 'stabilizer', 'merge_style', 'sitting_preset', 'lying_preset'],
    MOSSSharedCanvas: canvasWidgets,
    MOSSSharedPrompter: [...promptWidgets, ...colors.slice(5).flatMap(color =>
      ['prompt', 'type', 'framing', 'angle'].map(key => `${color}_${key}`)), ...colors.map(color => `${color}_focus`)],
    MOSSFromKrea2: ['auto_position_hint', 'output_mode', 'text_mode', 'text_style'],
    MOSSBBoxTextLink: ['target'],
    MOSSBBoxImageAnalysis: ['target', 'kind', 'system_prompt'],
  };
  const canvasTypes = new Set(['MOSSSharedCanvas', 'Krea2ElementFramingV1Canvas']);
  const promptTypes = new Set(['MOSSSharedPrompter', 'Krea2ElementFramingV1Prompt']);
  const exportTypes = { Krea2ElementJSONExportV1: 'Krea2', MOSSFromKrea2: 'MOSS' };
  const modifiers = { Krea2BBOXPromptEffect: 'promptEffect', Krea2BackgroundEffect: 'backgroundEffect' };
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const str = value => typeof value === 'string' ? value : undefined;
  const canonicalId = id => id.startsWith('wf:') ? id.slice(3).replaceAll('/', ':') : id;

  function readObject(value) {
    if (typeof value !== 'string' || value.length > 8 * 1024 * 1024) return {};
    try { const parsed = JSON.parse(value); return object(parsed) ? parsed : {}; }
    catch { return {}; }
  }

  function upstream(graph, value) {
    if (!Array.isArray(value) || value.length !== 2 || value[1] !== 0 ||
        !['string', 'number'].includes(typeof value[0]) || !own(graph, value[0])) return null;
    return [String(value[0]), graph[value[0]]];
  }

  function inputNode(graph, value, accepted, activeInputs, passPose = false) {
    const seen = new Set();
    while (seen.size < 128) {
      const ref = upstream(graph, value);
      if (!ref || seen.has(ref[0])) return null;
      const [id, node] = ref;
      seen.add(id);
      if (accepted.has(node.class_type)) return ref;
      if (node.class_type === 'ComfySwitchNode') value = activeInputs(graph, node)[0];
      else if (passPose && node.class_type === 'Krea2BBOXPoseGestureInjectorV1') value = node.inputs?.prompt_ui_data;
      else return null;
    }
    return null;
  }

  function isAssembler(node) {
    const type = node?.class_type;
    return own(exportTypes, type) || own(modifiers, type) ||
      canvasTypes.has(type) || promptTypes.has(type) || type === 'Krea2BBOXPoseGestureInjectorV1';
  }

  function roundEven(value) {
    const floor = Math.floor(value);
    return value - floor === 0.5 ? floor + (floor % 2 !== 0 ? 1 : 0) : Math.round(value);
  }

  function coordinateData(box, kind, width, height, bboxMode, kreaCanvas) {
    const raw = [box.x1, box.y1, box.x2, box.y2];
    const normalized = [box.nx1, box.ny1, box.nx2, box.ny2];
    const saved = Array.isArray(box.bbox) && box.bbox.length === 4 && box.bbox.every(Number.isFinite) ? box.bbox : null;
    const size = width && height ? [width, height, width, height] : null;
    const fromNormalized = size && normalized.every(Number.isFinite) ? normalized.map((number, index) => number * size[index]) : null;
    const original = raw.every(Number.isFinite) ? raw : null;
    const pixel = saved || (original || fromNormalized)?.map(roundEven);
    if (!size) return { pixel };

    if (kind === 'MOSS') {
      const source = kreaCanvas ? fromNormalized || original : original;
      if (!source) return { pixel };
      const [x1, x2] = [source[0], source[2]].sort((a, b) => a - b);
      const [y1, y2] = [source[1], source[3]].sort((a, b) => a - b);
      const stable = number => Math.round(number * 1e9) / 1e9;
      return { pixel, exportSpace: 'abs_centralized yxyx (px)', exportCoords: [
        Math.floor(stable(y1)) - Math.floor(height / 2), Math.floor(stable(x1)) - Math.floor(width / 2),
        Math.ceil(stable(y2)) - Math.floor(height / 2), Math.ceil(stable(x2)) - Math.floor(width / 2),
      ] };
    }

    const source = fromNormalized || saved || original;
    if (!source) return { pixel };
    const ordered = [Math.min(source[0], source[2]), Math.min(source[1], source[3]),
      Math.max(source[0], source[2]), Math.max(source[1], source[3])].map((number, i) => Math.max(0, Math.min(size[i], number)));
    if (ordered[0] >= ordered[2] || ordered[1] >= ordered[3]) return { pixel };
    const exportPixels = ordered.map(roundEven);
    return { pixel, exportSpace: bboxMode === 'pixel' ? 'pixel xyxy' : 'normalized_1000 xyxy',
      exportCoords: bboxMode === 'pixel' ? exportPixels : exportPixels.map((number, i) => roundEven(number / size[i] * 1000)) };
  }

  function storedString(graph, value, activeInputs) {
    const seen = new Set();
    while (typeof value !== 'string' && seen.size < 128) {
      const ref = upstream(graph, value);
      if (!ref || seen.has(ref[0])) return undefined;
      const [id, node] = ref;
      seen.add(id);
      if (node.class_type === 'ComfySwitchNode') value = activeInputs(graph, node)[0];
      else if (node.class_type === 'PrimitiveString' || node.class_type === 'PrimitiveStringMultiline') value = node.inputs?.value;
      else return undefined;
    }
    return str(value);
  }

  function externalTexts(graph, value, canvasId, activeInputs) {
    const items = new Map();
    const seen = new Set();
    let unresolved = false;
    while (value != null && seen.size < 128) {
      const ref = upstream(graph, value);
      if (!ref || seen.has(ref[0])) { unresolved = true; break; }
      const [id, node] = ref;
      seen.add(id);
      if (node.class_type === 'ComfySwitchNode') { value = activeInputs(graph, node)[0]; continue; }
      const inputs = node.inputs || {};
      if (node.class_type !== 'MOSSBBoxTextLink' && node.class_type !== 'MOSSBBoxImageAnalysis') { unresolved = true; break; }
      const targetCanvas = inputNode(graph, inputs.framing_data, canvasTypes, activeInputs);
      const target = storedString(graph, inputs.target, activeInputs);
      if (targetCanvas?.[0] === canvasId && target) {
        const text = node.class_type === 'MOSSBBoxTextLink' ? storedString(graph, inputs.text, activeInputs) : undefined;
        items.set(target, text === undefined ? { unresolved: true } : { text });
      } else if (!targetCanvas || !target) unresolved = true;
      value = inputs.previous;
    }
    return { items, unresolved };
  }

  function metadataForExport(graph, id, exporter, trail, helpers) {
    const { activeInputs, scalar } = helpers;
    const kind = exportTypes[exporter.class_type];
    const inputs = exporter.inputs || {};
    const canvas = inputNode(graph, inputs.framing_data, canvasTypes, activeInputs);
    const prompter = inputNode(graph, inputs.prompt_ui_data, promptTypes, activeInputs, kind === 'Krea2');
    if (!canvas && !prompter) return null;

    const canvasInputs = canvas?.[1].inputs || {};
    const prompt = prompter?.[1].inputs || {};
    const kreaCanvas = canvas?.[1].class_type === 'Krea2ElementFramingV1Canvas';
    const layout = readObject(canvasInputs.layout_data);
    const ui = readObject(prompt.prompt_ui_data);
    const preset = str(canvasInputs.preset)?.match(/^(\d+)\s*[x×]\s*(\d+)$/i);
    const dimension = (key, presetIndex) => {
      const value = canvasInputs[`${key}_override`] == null ? Number(preset?.[presetIndex] || scalar(graph, canvasInputs[key]) || layout[key])
        : scalar(graph, canvasInputs[`${key}_override`]);
      return Number.isInteger(value) && value > 0 && value <= 16384 ? value : undefined;
    };
    const width = dimension('width', 1);
    const height = dimension('height', 2);
    const slots = kind === 'MOSS' ? colors : kreaColors;
    const textValue = value => storedString(graph, value, activeInputs);
    const options = {};
    for (const key of kind === 'MOSS' ? ['output_mode', 'text_mode', 'text_style', 'auto_position_hint']
      : ['bbox_mode', 'output_format', 'output_mode', 'skip_empty', 'auto_position_hint']) {
      const value = scalar(graph, inputs[key]);
      if (value != null) options[key] = value;
    }
    const shared = slots.map(color => {
      const saved = ui.slotValues?.[color];
      return { color, text: textValue(prompt[`${color}_prompt`]),
        type: str(prompt[`${color}_type`]) ?? str(saved?.type),
        framing: str(prompt[`${color}_framing`]) ?? str(saved?.framing), angle: str(prompt[`${color}_angle`]) ?? str(saved?.angle),
        focus: kind === 'MOSS' ? str(prompt[`${color}_focus`]) ?? str(saved?.focus) : undefined,
        style: kind === 'MOSS' ? readStyle(saved?.textStyle) : undefined };
    });
    const external = kind === 'MOSS' && prompter && canvas ? externalTexts(graph, prompt.external_text, canvas[0], activeInputs) : null;
    const boxes = [];
    for (const [index, box] of (Array.isArray(layout.boxes) ? layout.boxes : []).entries()) {
      if (!object(box) || !slots.includes(box.slot)) continue;
      const boxId = str(box.id);
      const ownData = kind === 'MOSS' && object(box.promptData) ? box.promptData : null;
      const item = ownData ? { color: box.slot, name: str(ownData.name), text: str(ownData.prompt), type: str(ownData.type),
        framing: str(ownData.framing), angle: str(ownData.angle), focus: str(ownData.focus),
        style: readStyle(ownData.textStyle ?? ownData.text_style) } : shared[slots.indexOf(box.slot)];
      boxes.push({ ...item, id: boxId, order: index, individual: Boolean(ownData),
        external: external?.items.get(boxId), position: str(box.position_hint),
        ...coordinateData(box, kind, width, height, options.bbox_mode, kreaCanvas) });
    }
    const effects = trail.map(node => [modifiers[node.class_type], node.inputs]);
    if (kind === 'Krea2') {
      const pose = inputNode(graph, inputs.prompt_ui_data, new Set(['Krea2BBOXPoseGestureInjectorV1']), activeInputs);
      if (pose) effects.push(['pose', pose[1].inputs]);
    }
    const extra = Object.fromEntries(effects.map(([key, value]) => [key, effectDetails(value)]));
    const camera = readObject(canvasInputs.camera_data);
    for (const key of ['iso', 'shutter', 'aperture', 'focal_length']) if (str(camera[key])) options[key] = camera[key];

    return { kind, id: canonicalId(id), width, height, scene: textValue(prompt.scene), background: textValue(prompt.background),
      boxes, shared, options, extra, externalUnresolved: Boolean(external?.unresolved) };
  }

  function readStyle(style) {
    if (!object(style)) return undefined;
    return Object.fromEntries(['mode', 'font', 'weight', 'color', 'extra'].filter(key => str(style[key]) !== undefined).map(key => [key, style[key]]));
  }

  function effectDetails(inputs) {
    return Object.fromEntries(Object.entries(inputs || {}).filter(([key, value]) =>
      key !== 'prompt_in' && (typeof value === 'boolean' || typeof value === 'number' || (typeof value === 'string' && value !== ''))));
  }

  function extract(graph, roots, helpers) {
    const stack = roots.map(value => ({ value, trail: [] }));
    const seen = new Set();
    const layouts = [];
    while (stack.length && seen.size < 10000) {
      const { value, trail } = stack.pop();
      const ref = upstream(graph, value);
      if (!ref || seen.has(ref[0])) continue;
      const [id, node] = ref;
      seen.add(id);
      const inputs = node.inputs || {};
      if (own(exportTypes, node.class_type)) {
        const layout = metadataForExport(graph, id, node, trail, helpers);
        if (layout) layouts.push(layout);
      } else if (own(modifiers, node.class_type)) {
        stack.push({ value: inputs.prompt_in, trail: [...trail, node] });
      } else {
        const links = node.class_type === 'ComfySwitchNode' ? helpers.activeInputs(graph, node)
          : Object.entries(inputs).filter(([key]) => /^(?:text(?:_[gl])?|prompt|prompt_in|value|string|positive|conditioning(?:_\d+|_to|_from)?)$/.test(key)).map(([, link]) => link);
        for (const link of links) stack.push({ value: link, trail });
      }
    }
    return layouts;
  }

  return Object.freeze({ widgets, extract, isAssembler });
});
