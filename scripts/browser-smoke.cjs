// Real Chromium smoke test. No external network or image generation is required.
const {chromium,_electron}=require('playwright-core');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const {png,graph}=require('../tests/helpers/container-fixtures.cjs');
const candidates=[process.env.CHROME_PATH,'/usr/bin/chromium','/usr/bin/google-chrome','/opt/google/chrome/chrome'].filter(Boolean);
const executablePath=candidates.find(p=>fs.existsSync(p));
if(!process.env.ELECTRON_APP_PATH&&!executablePath)throw new Error('Set CHROME_PATH to an installed Chromium/Chrome executable');
(async()=>{
  const isElectron=Boolean(process.env.ELECTRON_APP_PATH);
  const browser=isElectron
    ? await _electron.launch({executablePath:process.env.ELECTRON_APP_PATH,timeout:30000})
    : await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
  const page=isElectron ? await browser.firstWindow() : await browser.newPage({viewport:{width:1280,height:900}});
  page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route(/^https?:/,route=>route.abort());
  if(isElectron){
    await page.waitForLoadState('domcontentloaded');
    assert.equal(page.url(),pathToFileURL(path.join(path.dirname(process.env.ELECTRON_APP_PATH),'resources','avif_prompt_viewer.html')).href);
  }else await page.goto(pathToFileURL(path.resolve('avif_prompt_viewer.html')).href);
  const load=async(name,bytes)=>page.locator('#fileInput').setInputFiles({name,mimeType:'image/png',buffer:bytes});
  await load('utf8.png',png('prompt',Buffer.from(JSON.stringify(graph('美しい猫, café')))));
  await page.waitForFunction(()=>document.querySelector('#positiveText').textContent==='美しい猫, café');
  await page.waitForFunction(()=>document.querySelector('#preview').naturalWidth===1);
  const moss = require('../tests/fixtures/moss-image.json');
  await load('moss.png',png('prompt',Buffer.from(JSON.stringify(moss.prompt))));
  await page.waitForFunction(()=>document.querySelector('#settingsText').textContent.includes('Model Family: MOSS-Image'));
  assert.equal(await page.locator('#positiveText').textContent(),moss.prompt['5'].inputs.text);
  assert.match(await page.locator('#settingsText').textContent(),/Size: 768x1024/);
  assert.doesNotMatch(await page.locator('#settingsText').textContent(),/test-disabled/);
  await page.locator('#editText').click();
  await page.locator('#positiveText').fill('red_hair, red_hair, blue_eyes');
  await page.locator('#settingsText').fill('My edited settings');
  await page.locator('#languageSelect').selectOption('ja');
  assert.equal(await page.locator('#positiveText').textContent(),'red_hair, red_hair, blue_eyes');
  assert.equal(await page.locator('#settingsText').textContent(),'My edited settings');
  await page.locator('#formatPrompt').click();
  assert.equal(await page.locator('#positiveText').textContent(),'red hair, blue eyes');
  await page.locator('#themeSelect').selectOption('neon');
  assert.equal(await page.locator('body').getAttribute('data-theme'),'neon');
  for(const file of ['H3_Character_Sheet_Designer_wf.json','QwenImage21_Character_Sheet_Designer_wf.json']){
    const workflow=fs.readFileSync(path.join('tests/fixtures/workflows',file));
    await load(file+'.png',png('workflow',workflow));
    await page.waitForFunction(()=>document.querySelector('#summaryList').textContent.includes('再構築'));
    assert.ok((await page.locator('#positiveText').textContent()).length>1000);
    assert.match(await page.locator('#summaryList').textContent(),/652abf0|277da76/);
    await page.locator('#preview').click();
    assert.equal(await page.locator('#lightbox').getAttribute('aria-hidden'),'false');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#lightbox').getAttribute('aria-hidden'),'true');
    assert.equal(await page.locator('#lightboxImage').getAttribute('src'),null);
  }
  for (const family of ['Krea2', 'MOSS']) {
    const isMoss = family === 'MOSS';
    const first = { id: 'first', slot: 'red', x1: 16, y1: 32, x2: 224, y2: 288, bbox: [16, 32, 224, 288] };
    const original = '  Original 赤\nSecond line  ';
    const boxes = isMoss ? [{ ...first, promptData: { prompt: original, type: 'character' } },
      { ...first, id: 'second', promptData: { prompt: 'Second red box', type: 'text' } }] : [first];
    const bboxGraph = {
      ...graph(['3', 0]),
      3: { class_type: isMoss ? 'MOSSFromKrea2' : 'Krea2ElementJSONExportV1', inputs: { framing_data: ['4', 0], prompt_ui_data: ['5', 0] } },
      4: { class_type: isMoss ? 'MOSSSharedCanvas' : 'Krea2ElementFramingV1Canvas', inputs: { width: 512, height: 512, layout_data: JSON.stringify({ boxes }) } },
      5: { class_type: isMoss ? 'MOSSSharedPrompter' : 'Krea2ElementFramingV1Prompt', inputs: { red_prompt: original } },
    };
    await load(`${family}-bbox.png`, png('prompt', Buffer.from(JSON.stringify(bboxGraph))));
    await page.waitForFunction(name => document.querySelector('#bboxTitle').textContent === name, `${family} BBox`);
    assert.equal(await page.locator('#bboxPanel').isVisible(), true);
    const firstCard = page.locator('[data-bbox-key="box:first"]');
    assert.equal(await firstCard.locator('.bbox-original').textContent(), original);
    assert.match(await firstCard.locator('.bbox-fields').textContent(), /16, 32, 224, 288/);
    assert.equal(await firstCard.getByRole('button').count(), 1);
    assert.equal(await page.locator('[data-bbox-key="box:second"]').count(), isMoss ? 1 : 0);
    assert.match(await page.locator('#positiveText').textContent(), /最終プロンプトは保存されていません/);
  }
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 384;
    const context = canvas.getContext('2d');
    context.fillStyle = '#8d5030';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    const files = new DataTransfer();
    for (let i = 0; i < 96; i++) {
      files.items.add(new File([blob], `photo-${i}.png`, { type: 'image/png' }));
    }
    const input = document.querySelector('#folderInput');
    input.files = files.files;
    input.dispatchEvent(new Event('change'));
  });
  const firstThumb = '#folderList [data-folder-index="0"]';
  const lastThumb = '#folderList [data-folder-index="95"]';
  const verifyThumbnail = selector => page.waitForFunction(button => {
    const image = document.querySelector(`${button} img`);
    return image?.complete && image.naturalWidth > 0 && image.naturalWidth < 512 &&
      image.naturalWidth === Math.ceil(image.clientWidth * window.devicePixelRatio);
  }, selector);
  await page.locator(firstThumb).evaluate(button => button.scrollIntoView({ block: 'nearest' }));
  await verifyThumbnail(firstThumb);
  assert.equal(await page.locator(`${lastThumb} img`).getAttribute('src'), null);
  await page.locator(lastThumb).evaluate(button => button.scrollIntoView({ block: 'nearest' }));
  await verifyThumbnail(lastThumb);
  await page.waitForFunction(button => !document.querySelector(`${button} img`).hasAttribute('src'), firstThumb);
  await page.locator(lastThumb).click();
  await page.waitForFunction(() => document.querySelector('#fileInfo').textContent.includes('photo-95.png') &&
    document.querySelector('#preview').naturalWidth === 512);
  await page.locator('#clearAll').click();
  assert.equal(await page.locator('#folderList img').count(), 0);
  await load('metadata-free.png',png(null,Buffer.alloc(0)));
  await page.waitForFunction(()=>document.querySelector('#status').classList.contains('warn'));
  assert.equal(await page.locator('#bboxPanel').isHidden(), true);
  await page.locator('#clearAll').click();
  assert.equal(await page.locator('#positiveText').textContent(),'');
  assert.equal(await page.locator('#preview').getAttribute('src'),null);
  assert.deepEqual(errors,[]);
  console.log((isElectron?'Installed Electron':'Chromium')+' smoke passed: PNG decoding, UTF-8, edits, Format, language, theme, H3/Qwen/BBox, thumbnail resizing and release, original preview and Clear');
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
