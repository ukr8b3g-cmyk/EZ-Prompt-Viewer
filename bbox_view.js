/* Render normalized BBox records. All metadata text is escaped before display. */
const BBoxView = (() => {
  const labels = {
    ja: { all: 'BBox情報をコピー', copy: '原文をコピー', finalMissing: '生成時の最終プロンプトは保存されていません',
      scene: 'シーン', background: '背景', canvas: 'キャンバス', shared: '色別の共有設定', details: '書き出し・追加設定',
      api: '実行時入力', workflow: 'ワークフロー', alternate: 'ワークフローとの差分', missing: '保存値なし', empty: '本文なし',
      noBox: '枠なし', removed: 'この枠はワークフローにありません', original: '原文', source: '出所', pixel: '左上原点 xyxy (px)',
      converted: '書き出し座標（換算）', external: '外部入力', externalMissing: '外部入力の結果は未保存', individual: '枠別設定', inherited: '同色の共有設定',
      name: '保存名', id: '枠ID', position: '位置ヒント', style: '文字スタイル', promptEffect: 'プロンプト効果', backgroundEffect: '背景効果', pose: 'ポーズ' },
    en: { all: 'Copy BBox Data', copy: 'Copy Original', finalMissing: 'The final generation prompt was not saved',
      scene: 'Scene', background: 'Background', canvas: 'Canvas', shared: 'Shared Color Settings', details: 'Export and Additional Settings',
      api: 'Saved execution inputs', workflow: 'Saved workflow', alternate: 'Differences in Saved Workflow', missing: 'No saved value', empty: 'No text',
      noBox: 'No box', removed: 'This box is absent from the saved workflow', original: 'Original', source: 'Source', pixel: 'Top-left xyxy (px)',
      converted: 'Export coordinates (converted)', external: 'External text', externalMissing: 'External text output was not saved', individual: 'Individual settings', inherited: 'Shared color settings',
      name: 'Saved name', id: 'Box ID', position: 'Position hint', style: 'Text style', promptEffect: 'Prompt effect', backgroundEffect: 'Background effect', pose: 'Pose' },
  };
  const hues = { red: '#ff6c70', blue: '#71adff', yellow: '#f4d66d', green: '#6fdb93', magenta: '#ef82d1', cyan: '#69ddea', orange: '#ffab67' };
  const language = lang => labels[lang] || labels.en;

  function describe(layout, l) {
    const cards = [
      { key: 'scene', title: l.scene, text: layout.scene, open: Boolean(layout.scene) },
      { key: 'background', title: l.background, text: layout.background, open: Boolean(layout.background) },
    ];
    function describeBox(item, frame) {
      const color = item.color.toUpperCase();
      const title = [color, item.name, !frame && l.noBox].filter(Boolean).join(' · ');
      const fields = [
        [l.id, item.id], [l.name, item.name], ['Type', item.type === 'obj' ? 'object' : item.type],
        ['Framing', item.framing], ['Angle', item.angle], ['Focus', item.focus],
        [l.source, frame && layout.kind === 'MOSS' ? (item.individual ? l.individual : l.inherited) : undefined],
        [l.pixel, item.pixel?.join(', ')], [l.converted, item.exportCoords && `${item.exportSpace} [${item.exportCoords.join(', ')}]`],
        [l.position, item.position],
        [l.style, item.type === 'text' && item.style ? Object.entries(item.style).filter(([, value]) => value !== '').map(([key, value]) => `${key}=${value}`).join(' / ') : undefined],
      ].filter(([, value]) => value !== undefined && value !== '');
      if (item.external) fields.push([l.external, item.external.unresolved ? l.externalMissing : item.external.text || l.empty]);
      return { key: frame ? `box:${item.id || item.order}` : `color:${item.color}`, title, color: item.color,
        text: item.text, fields, open: Boolean(frame || item.text) };
    }

    if (layout.kind === 'Krea2') {
      for (const shared of layout.shared) {
        const frames = layout.boxes.filter(box => box.color === shared.color);
        if (frames.length) cards.push(...frames.map(box => describeBox(box, true)));
        else cards.push(describeBox(shared, false));
      }
    } else {
      cards.push(...layout.boxes.map(box => describeBox(box, true)));
      for (const shared of layout.shared) {
        const used = layout.boxes.some(box => box.color === shared.color);
        const card = describeBox(shared, false);
        card.group = used || !shared.text;
        if (used) card.title = shared.color.toUpperCase();
        cards.push(card);
      }
    }
    const extra = Object.entries(layout.options).map(([key, value]) => [key, String(value)]);
    for (const [key, values] of Object.entries(layout.extra)) {
      if (Object.keys(values).length) extra.push([l[key], Object.entries(values).map(([name, value]) => `${name}=${value}`).join('\n')]);
    }
    if (layout.externalUnresolved) extra.push([l.external, l.externalMissing]);
    if (extra.length) cards.push({ key: 'options', title: l.details, fields: extra });
    return cards;
  }

  function render(entries, lang, escape) {
    const l = language(lang);
    const copies = [''];
    const copyBlocks = [];

    function renderCard(card, copied) {
      const rows = card.fields || [];
      const hasText = Object.prototype.hasOwnProperty.call(card, 'text');
      const shown = card.text === undefined ? l.missing : card.text || l.empty;
      const content = [...rows.map(([name, value]) => `${name} = ${value}`), hasText ? `${l.original}\n${shown}` : ''].filter(Boolean);
      copied.push(`[${card.title}]\n${content.join('\n')}`);
      const text = hasText ? `<div class="prompt-text bbox-original">${escape(shown)}</div>` : '';
      let copy = '';
      if (card.text) {
        const index = copies.push(card.text) - 1;
        copy = `<button class="copy-btn" type="button" data-bbox-copy="${index}" aria-label="${escape(`${card.title} ${l.copy}`)}">${escape(l.copy)}</button>`;
      }
      const dot = card.color ? `<span class="bbox-dot" style="--box-color:${hues[card.color]}" aria-hidden="true"></span> ` : '';
      const details = rows.length ? `<dl class="bbox-fields">${rows.map(([name, value]) => `<dt>${escape(name)}</dt><dd>${escape(value)}</dd>`).join('')}</dl>` : '';
      return `<details class="bbox-card" data-bbox-key="${escape(card.key)}" ${card.open ? 'open' : ''}><summary>${dot}${escape(card.title)}</summary><div class="bbox-body">${text}${copy}${details}</div></details>`;
    }

    function renderSource(layout, source, cards) {
      const size = layout.width && layout.height ? `${layout.width} × ${layout.height} px` : l.missing;
      const title = `${layout.kind} BBox · ${l[source]}${entries.length > 1 ? ` · #${layout.id}` : ''}`;
      const copied = [title, `${l.canvas} = ${size}`];
      const primary = cards.filter(card => !card.group).map(card => renderCard(card, copied)).join('');
      const grouped = cards.filter(card => card.group);
      const shared = grouped.length ? `<details class="bbox-card"><summary>${escape(l.shared)}</summary>${grouped.map(card => renderCard(card, copied)).join('')}</details>` : '';
      copyBlocks.push(copied.join('\n\n'));
      return `<div class="bbox-layout"><h3>${escape(title)}</h3><div class="bbox-note">${escape(`${l.canvas} ${size}`)}</div>${primary}${shared}</div>`;
    }

    const html = entries.map(({ layout, source, alternate }) => {
      const cards = describe(layout, l);
      const primary = renderSource(layout, source, cards);
      if (!alternate) return primary;
      const byKey = new Map(cards.map(card => [card.key, card]));
      const other = describe(alternate, l);
      const changes = other.filter(card => JSON.stringify(card) !== JSON.stringify(byKey.get(card.key)));
      const otherKeys = new Set(other.map(card => card.key));
      for (const card of cards.filter(card => card.key.startsWith('box:') && !otherKeys.has(card.key))) {
        changes.push({ key: card.key, title: card.title, fields: [[l.source, l.removed]], open: true });
      }
      if (!changes.length && alternate.width === layout.width && alternate.height === layout.height) return primary;
      return `${primary}<details class="bbox-card"><summary>${escape(l.alternate)}</summary>${renderSource(alternate, 'workflow', changes)}</details>`;
    }).join('');
    copies[0] = copyBlocks.join('\n\n');
    const kinds = [...new Set(entries.map(entry => entry.layout.kind))];
    return { html, copies, title: `${kinds.join(' / ')} BBox`, copyLabel: l.all };
  }

  return { render, language };
})();
