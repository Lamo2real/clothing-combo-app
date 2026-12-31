import { shrink } from "./resize";

addEventListener("message", ({ data }: MessageEvent<{ id: number; file: Blob }>) => {
  shrink(data.file).then(
    (result) => postMessage({ id: data.id, result }),
    () => postMessage({ id: data.id }),
  );
});
