/* Apply the saved overall theme before the stylesheet paints. */
try {
  const savedTheme = localStorage.getItem("lumen.theme");
  if (["soda", "lemon", "mint", "sky"].includes(savedTheme)) {
    document.documentElement.dataset.theme = savedTheme;
  }
} catch (error) {
  /* localStorage can be unavailable; the default theme still applies. */
}
