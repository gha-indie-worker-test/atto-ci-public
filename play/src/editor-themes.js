const key = 'atto-playground-editor-theme';
const valid = new Set(['atto','vscode','intellij','sublime','zed','emacs','vim']);
const picker = document.querySelector('[data-editor-theme-picker]');
function apply(value) {
  const theme = valid.has(value) ? value : 'atto';
  document.documentElement.dataset.editorTheme = theme;
  if (picker) picker.value = theme;
}
try { apply(localStorage.getItem(key)); } catch { apply('atto'); }
picker?.addEventListener('change', () => {
  apply(picker.value);
  try { localStorage.setItem(key, picker.value); } catch { /* optional persistence */ }
});
window.addEventListener('storage', event => {
  if (event.key === key || event.key === null) apply(event.newValue);
});
