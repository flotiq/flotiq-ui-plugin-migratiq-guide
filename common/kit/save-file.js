/** Hands a file made on this page to the browser's download. */
export function saveFile(name, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', name);
  link.click();
  // The browser has taken the file by now; the address would otherwise hold it in memory
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
