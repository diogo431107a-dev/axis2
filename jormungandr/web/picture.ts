// A picture an admin picks from their computer, checked before it is sent: in the studio and in the
// album's zoom alike. The server checks it again.
import { wrongShape } from "../shared/studio.ts";

/** A file as a data: address, the only kind besides the site's own that the page may show pictures from. */
function dataUrl(file: File): Promise<string> {
  return new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.onerror = () => fail(r.error ?? new Error("The file couldn't be read"));
    r.readAsDataURL(file);
  });
}

/** The file in base64 if the browser can show it and it has a card's proportions, or why not. */
export async function readPicture(file: File): Promise<{ image: string } | { error: string }> {
  if (file.size > 20 * 1024 * 1024) return { error: "The picture is larger than 20 MB" };
  const img = new Image();
  let url: string;
  try {
    url = await dataUrl(file);
    img.src = url;
    await img.decode();
  } catch {
    return { error: "That file can't be shown as a picture" };
  }
  const error = wrongShape(img.naturalWidth, img.naturalHeight);
  return error ? { error } : { image: url.slice(url.indexOf(",") + 1) };
}
