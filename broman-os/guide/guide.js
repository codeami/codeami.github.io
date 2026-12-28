// Tap or click any guide screenshot to enlarge it inside its scrollable figure frame.
(() => {
  for (const img of document.querySelectorAll('.gd-main figure img')) {
    img.addEventListener('click', () => {
      if (img.parentElement) img.parentElement.classList.toggle('zoom');
    });
  }
})();
