/**
 * Files dropped beside a chat: a browser would leave Hearth and open the file. Here nothing happens, and the pointer says so.
 * A chat and the send screen take files themselves, and dragged text is left alone.
 */
export function ignoreStrayDrops(): void {
  const stray = (e: DragEvent): void => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  };
  window.addEventListener('dragover', stray);
  window.addEventListener('drop', stray);
}
