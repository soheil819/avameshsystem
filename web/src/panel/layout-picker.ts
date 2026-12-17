const layouts = ['classic', 'atlas', 'glass'] as const;
type Layout = typeof layouts[number];

export function createLayoutPicker(onSelect: (id: Layout) => void) {
  const card = document.createElement('section');
  card.className = 'card layout-theme-card';
  card.setAttribute('aria-labelledby', 'layoutTitle');
  const title = document.createElement('h2');
  title.id = 'layoutTitle';
  const hint = document.createElement('p');
  hint.className = 'help';
  const group = document.createElement('div');
  group.className = 'layout-theme-options';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-labelledby', title.id);
  card.append(title, hint, group);

  const choices = layouts.map(id => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ghost';
    button.dataset.layoutTheme = id;
    const sample = document.createElement('span');
    sample.className = 'layout-preview';
    sample.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    const check = document.createElement('span');
    check.className = 'layout-theme-check';
    check.setAttribute('aria-hidden', 'true');
    check.textContent = '✓';
    button.append(sample, label, check);
    button.addEventListener('click', () => onSelect(id));
    group.append(button);
    return { id, button, label };
  });

  function select(value: string): Layout {
    const layout = layouts.find(id => id === value) ?? 'classic';
    for (const { id, button } of choices) button.setAttribute('aria-pressed', String(id === layout));
    return layout;
  }

  function translate(t: (key: string, fallback: string) => string) {
    title.textContent = t('theme.layout', 'ظاهر پنل');
    hint.textContent = t('theme.layoutHint', 'هر سه تم با رنگ تأکیدی انتخابی شما کار می‌کنند.');
    const names = { classic: 'نئون', atlas: 'اطلس', glass: 'شیشه‌ای' };
    for (const { id, label } of choices) label.textContent = t(`theme.layout.${id}`, names[id]);
  }

  return { card, select, translate };
}
