function openHashSection() {
  const id = location.hash.slice(1);
  if (!id) return;
  const target = document.getElementById(id);
  if (!target) return;
  const section = target.closest('details');
  if (section) section.open = true;
  target.scrollIntoView();
}

openHashSection();
window.addEventListener('hashchange', openHashSection);
