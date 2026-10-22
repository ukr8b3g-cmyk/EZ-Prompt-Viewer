const test = require('node:test');
const assert = require('node:assert/strict');
const { parserContext } = require('./helpers/parser-harness.cjs');
const { png } = require('./helpers/container-fixtures.cjs');
// Synthetic API graph and workflow; no user image metadata is published.
const fixture = require('./fixtures/moss-image.json');
const expectedPrompt = fixture.prompt['5'].inputs.text;

function assertMossMetadata(result) {
  assert.equal(result.positive, expectedPrompt);
  assert.equal(result.negative, '');
  assert.doesNotMatch(result.positive, /STALE SYNTHETIC CATALOG TEXT/i);
  for (const setting of [
    'Model Family: MOSS-Image',
    'Model: MOSS-Image/test-model.safetensors',
    'Text Encoder: test-text-encoder.safetensors',
    'VAE: test-vae.safetensors',
    'Steps: 8', 'CFG scale: 1', 'Seed: 42',
    'Sampler: euler', 'Scheduler: simple', 'Denoise: 1', 'Size: 768x1024',
  ]) assert.ok(result.settings.split(', ').includes(setting), setting + ' in ' + result.settings);
}

test('MOSS API graph displays the generated prompt, resources, settings and enabled LoRAs', () => {
  const result = parserContext().extractComfyPromptData(fixture.prompt);
  assertMossMetadata(result);
  assert.match(result.settings, /Active LoRA: test-active-a.safetensors @1; test-active-b.safetensors @0.5/);
  assert.doesNotMatch(result.settings, /test-disabled/);
});

test('MOSS PNG API metadata keeps the same generation information', () => {
  const bytes = png('prompt', Buffer.from(JSON.stringify(fixture.prompt)));
  const result = parserContext().parseMetadata(bytes, { name: 'moss.png' });
  assertMossMetadata(result);
  assert.equal(result.provenance.kind, 'saved-graph');
});

test('MOSS workflow-only reconstruction resolves EmptyFlux2LatentImage widgets', () => {
  const result = parserContext().normalizeRecords([{ label: 'PNG workflow', value: fixture.workflow }]);
  assertMossMetadata(result);
  assert.equal(result.provenance.kind, 'workflow-reconstructed');
  // The generic workflow adapter reports unsupported rgthree widgets explicitly.
  assert.match(result.warnings.join(' '), /Unsupported positional widgets/);
});

test('saved MOSS graph wins over stale catalog prompts and workflow reconstruction', () => {
  const result = parserContext().normalizeRecords([
    { label: 'PNG workflow', value: fixture.workflow },
    { label: 'PNG prompt', value: fixture.prompt },
  ]);
  assertMossMetadata(result);
  assert.equal(result.provenance.kind, 'saved-graph');
  assert.doesNotMatch(result.settings, /test-disabled/);
});

test('MOSS loader identifies renamed checkpoints without relying on prompt text', () => {
  const graph = structuredClone(fixture.prompt);
  graph['2'].inputs.unet_name = 'renamed-model.safetensors';
  assert.match(parserContext().extractComfyPromptData(graph).settings, /Model Family: MOSS-Image/);
});

for (const name of [
  'moss_image_sft_int8_convrot.safetensors',
  'models/MOSS-Image/renamed.safetensors',
  'MOSS-Image\\moss_image_sft.safetensors',
]) test('MOSS checkpoint family fallback: ' + name, () => {
  const graph = structuredClone(fixture.prompt);
  delete graph['3'].inputs.type;
  graph['2'].inputs.unet_name = name;
  assert.match(parserContext().extractComfyPromptData(graph).settings, /Model Family: MOSS-Image/);
});

test('disconnected MOSS loaders and MOSS prompt text do not classify another model', () => {
  const graph = structuredClone(fixture.prompt);
  graph['2'].inputs.unet_name = 'other.safetensors';
  graph['3'].inputs.type = 'flux2';
  graph.unused = { class_type: 'CLIPLoader', inputs: { type: 'moss_image' } };
  assert.doesNotMatch(parserContext().extractComfyPromptData(graph).settings, /Model Family:/);
});

test('MOSS metadata chips include family and latent dimensions', () => {
  const context = parserContext();
  const chips = context.parseSettings(context.extractComfyPromptData(fixture.prompt).settings);
  assert.ok(chips.some(([key, value]) => key === 'MODELFAMILY' && value === 'MOSS-Image'));
  assert.ok(chips.some(([key, value]) => key === 'SIZE' && value === '768x1024'));
});
