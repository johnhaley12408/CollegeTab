window.addEventListener('pointermove', event => {
  document.documentElement.style.setProperty('--mx', `${(event.clientX / innerWidth) * 100}%`);
  document.documentElement.style.setProperty('--my', `${(event.clientY / innerHeight) * 100}%`);
});
