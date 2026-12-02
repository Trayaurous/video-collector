import { TAG_GROUPS, TAG_ALIASES, PRESET_TAGS, normalizeTags } from './shared/tags.mjs';
export function createTagPicker() {
  const $ = id => document.getElementById(id);
  let selected = [], custom = [];
  function button(text, action, className = '') {
    const node = document.createElement('button'); node.type = 'button'; node.textContent = text; node.className = className; node.addEventListener('click', action); return node;
  }
  function close(focus = false) { $('tags-panel').hidden = true; $('tag-search-field').hidden = true; $('tags-toggle').setAttribute('aria-expanded', 'false'); if (focus) $('tags-toggle').focus(); }
  function commit() {
    $('tags').value = selected.join(', ');
    $('tags').dispatchEvent(new Event('input', { bubbles: true }));
    $('selected-tags').replaceChildren(...selected.map(tag => {
      const node = button(`${tag} ×`, () => { selected = selected.filter(t => t !== tag); commit(); render(); $('tags-toggle').focus(); }, 'selected-tag');
      node.setAttribute('aria-label', `移除标签：${tag}`); return node;
    }));
  }
  function render() {
    const q = $('tag-search').value.trim().toLowerCase();
    const groups = [...TAG_GROUPS, { name: '自定义', tags: normalizeTags([...custom, ...selected]).filter(t => !PRESET_TAGS.includes(t)).map(name => ({ name, description: '' })) }];
    $('tag-options').replaceChildren();
    for (const group of groups) {
      const tags = group.tags.filter(t => !q || `${t.name} ${t.description} ${Object.keys(TAG_ALIASES).filter(a => TAG_ALIASES[a] === t.name).join(' ')}`.toLowerCase().includes(q));
      if (!tags.length) continue;
      const section = document.createElement('div'), title = document.createElement('h3'), options = document.createElement('div');
      title.textContent = group.name; options.className = 'tag-options-group';
      for (const tag of tags) {
        const node = button(tag.name, () => {
          selected = selected.includes(tag.name) ? selected.filter(t => t !== tag.name) : [...selected, tag.name];
          commit(); node.setAttribute('aria-pressed', String(selected.includes(tag.name)));
        });
        node.setAttribute('aria-pressed', String(selected.includes(tag.name))); node.title = tag.description; options.append(node);
      }
      section.append(title, options); $('tag-options').append(section);
    }
    const candidate = normalizeTags([$('tag-search').value])[0];
    $('tag-create').hidden = !q || !candidate || /[,，]/.test(candidate) || [...PRESET_TAGS,...custom,...selected].includes(candidate);
    $('tag-create').textContent = candidate ? `添加“${candidate}”` : '';
  }
  $('tags-toggle').addEventListener('click', () => {
    if (!$('tags-panel').hidden) { close(); return; }
    $('tag-search').value = ''; render(); $('tags-panel').hidden = false; $('tag-search-field').hidden = false; $('tags-toggle').setAttribute('aria-expanded', 'true'); $('tag-search').focus();
  });
  $('tag-search').addEventListener('input', render);
  $('tag-create').addEventListener('click', () => {
    const tag = normalizeTags([$('tag-search').value])[0]; if (!tag || tag.length > 80 || /[,，]/.test(tag)) return;
    selected = normalizeTags([...selected, tag]); custom = normalizeTags([...custom, tag]); commit(); $('tag-search').value = ''; render(); $('tag-search').focus();
  });
  $('tag-search').addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); const option = $('tag-options').querySelector('button'); if (!$('tag-create').hidden) $('tag-create').click(); else option?.click(); }
  });
  $('tag-picker').addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); close(true); } });
  document.addEventListener('pointerdown', event => { if (!event.target.closest('#tag-picker')) close(); });
  $('tag-picker').addEventListener('focusout', event => { if (!event.relatedTarget || !$('tag-picker').contains(event.relatedTarget)) close(); });
  return {
    set(tags) { selected = normalizeTags(tags); close(); commit(); },
    suggest(items) { custom = normalizeTags(items.flatMap(item => item.tags)); render(); }
  };
}
