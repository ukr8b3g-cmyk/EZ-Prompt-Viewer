const test = require('node:test');
const assert = require('node:assert/strict');
const { parserContext } = require('./helpers/parser-harness.cjs');
const { widgets } = require('../bbox_metadata.js');

const kreaColors = ['red', 'blue', 'yellow', 'green', 'magenta'];
const box = (slot, id, promptData) => ({ id, slot, x1: 10.4, y1: 20.9, x2: 50.2, y2: 60.1, bbox: [10, 21, 50, 60], promptData });
function makeGraph(kind, boxes, prompt = {}) {
  const moss = kind === 'MOSS';
  return {
    1: { class_type: moss ? 'MOSSSharedCanvas' : 'Krea2ElementFramingV1Canvas', inputs: { width: 1024, height: 1344, layout_data: JSON.stringify({ boxes }) } },
    2: { class_type: moss ? 'MOSSSharedPrompter' : 'Krea2ElementFramingV1Prompt', inputs: { scene: ' scene\n', background: '背景 ', ...prompt } },
    3: { class_type: moss ? 'MOSSFromKrea2' : 'Krea2ElementJSONExportV1', inputs: { framing_data: ['1', 0], prompt_ui_data: ['2', 0], ...(moss ? { text_mode: 'literal' } : { bbox_mode: 'normalized_1000' }) } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: ['3', 0] } },
    5: { class_type: 'KSampler', inputs: { positive: ['4', 0], steps: 10 } },
    6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0] } },
    7: { class_type: 'SaveAnimatedWEBP', inputs: { images: ['6', 0] } },
  };
}

function toWorkflow(graph) {
  const links = [];
  const nodes = Object.entries(graph).map(([id, node]) => {
    const inputs = Object.entries(node.inputs).filter(([, value]) => Array.isArray(value)).map(([name, value], slot) => {
      const link = links.length + 1;
      links.push([link, Number(value[0]), value[1], Number(id), slot, '*']);
      return { name, link };
    });
    const positional = widgets[node.class_type];
    const saved = positional ? { widgets_values: positional.map(name => node.inputs[name] ?? null) }
      : { widgets_values_named: Object.fromEntries(Object.entries(node.inputs).filter(([, value]) => !Array.isArray(value))) };
    return { id: Number(id), type: node.class_type, mode: 0, inputs, outputs: [{ name: 'output', type: '*' }], ...saved };
  });
  return { nodes, links };
}

test('Krea2 reads all five named inputs and does not use another color for an empty box', () => {
  const graph = makeGraph('Krea2', kreaColors.map(color => box(color, color)),
    Object.fromEntries(kreaColors.map(color => [`${color}_prompt`, ` ${color}\n `])));
  const context = parserContext();
  const result = context.normalizeRecords([{ label: 'PNG prompt', value: graph }]);
  const { layout } = result.bbox[0];
  assert.equal(result.positive, '');
  assert.equal(layout.scene, ' scene\n');
  assert.deepEqual(Array.from(layout.boxes, item => item.text), kreaColors.map(color => ` ${color}\n `));
  assert.deepEqual(Array.from(layout.boxes[0].exportCoords), [10, 16, 49, 45]);
  graph[2].inputs.blue_prompt = '';
  assert.equal(context.extractComfyPromptData(graph).bbox[0].boxes[1].text, '');
});

test('MOSS preserves multiple same-color IDs, explicit empty overrides, Text and shared values', () => {
  const graph = makeGraph('MOSS', [box('red', 'first', { prompt: '', type: 'text', framing: 'Auto' }),
    box('red', 'second'), box('cyan', 'third', { prompt: '  line | 記号\n ', name: 'Lettering', type: 'text', focus: 'Hands', textStyle: { font: 'serif' } })],
  { red_prompt: 'Shared red', red_type: 'character', orange_prompt: 'No frame' });
  const data = parserContext().extractComfyPromptData(graph);
  const [first, second, third] = data.bbox[0].boxes;
  assert.equal(data.positive, '');
  assert.equal(first.text, '');
  assert.equal(second.text, 'Shared red');
  assert.equal(third.text, '  line | 記号\n ');
  assert.equal(third.name, 'Lettering');
  assert.equal(third.style.font, 'serif');
  assert.equal(third.focus, 'Hands');
  assert.deepEqual(Array.from(third.exportCoords), [-652, -502, -611, -461]);
  assert.equal(data.bbox[0].shared[6].text, 'No frame');
});

test('workflow-only and paired metadata use the active BBox path and preserve source differences', () => {
  const api = makeGraph('Krea2', [box('red', 'one')], { red_prompt: 'API text', red_framing: 'Cowboy shot' });
  const workflow = toWorkflow(makeGraph('Krea2', [box('red', 'one')], { red_prompt: 'Workflow text', red_framing: 'Cowboy shot' }));
  const context = parserContext();
  const wfRecord = { label: 'PNG workflow', value: workflow };
  const single = context.normalizeRecords([wfRecord]);
  assert.equal(single.bbox[0].source, 'workflow');
  assert.equal(single.bbox[0].layout.boxes[0].text, 'Workflow text');
  const paired = context.normalizeRecords([wfRecord, { label: 'PNG prompt', value: api }]);
  assert.equal(paired.bbox[0].layout.boxes[0].text, 'API text');
  assert.equal(paired.bbox[0].alternate.boxes[0].text, 'Workflow text');
  api[5].inputs.positive = ['8', 0];
  api[8] = { class_type: 'CLIPTextEncode', inputs: { text: 'Actual prompt' } };
  api[9] = { class_type: 'KSampler', inputs: { positive: ['4', 0] } };
  const disconnected = context.extractComfyPromptData(api);
  assert.equal(disconnected.positive, 'Actual prompt');
  assert.equal(disconnected.bbox.length, 0);
});

test('MOSS external text is a separate saved value and dynamic analysis stays unresolved', () => {
  const graph = makeGraph('MOSS', [box('red', 'one'), box('blue', 'two')], { red_prompt: 'Manual' });
  graph[2].inputs.external_text = ['9', 0];
  graph[8] = { class_type: 'MOSSBBoxImageAnalysis', inputs: { target: 'two', framing_data: ['1', 0] } };
  graph[9] = { class_type: 'MOSSBBoxTextLink', inputs: { target: 'one', framing_data: ['1', 0], text: '  linked | text\n', previous: ['8', 0] } };
  const { boxes } = parserContext().extractComfyPromptData(graph).bbox[0];
  assert.equal(boxes[0].text, 'Manual');
  assert.equal(boxes[0].external.text, '  linked | text\n');
  assert.equal(boxes[1].external.unresolved, true);
});
