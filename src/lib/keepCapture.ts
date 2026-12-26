/**
 * A photo or video taken with the camera from a chat exists only in this page until it is sent. A copy goes to the device's downloads first, the only
 * place a page may save to, so a send that is cut off never loses it. Without a touch screen the same button picks a file that is there already.
 */
export function keepCapture(list: FileList | File[] | null, now = new Date()): number {
  if (!matchMedia('(pointer: coarse)').matches) return 0;
  const files = Array.from(list ?? []).filter((f) => f.size > 0);
  const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  files.forEach((f, i) => {
    const url = URL.createObjectURL(f);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Hearth-${stamp}${i ? `-${i + 1}` : ''}${ending(f)}`;
    document.body.append(a);
    a.click();
    a.remove();
    // The browser reads it after the click; a long video needs a while.
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
  });
  return files.length;
}

const two = (n: number): string => String(n).padStart(2, '0');

function ending(f: File): string {
  const own = /\.[a-z0-9]{2,5}$/i.exec(f.name)?.[0];
  return own ?? (f.type.startsWith('video/') ? '.mp4' : '.jpg');
}
