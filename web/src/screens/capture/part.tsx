// The camera and the check sheet: fetched as soon as Add opens. Not React.lazy, which holds a finished part back for
// 300 ms once it has shown nothing.
import { useEffect, useState, type ComponentType } from "react";
import { toastError } from "../../ui/toast";

export function part<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let Loaded: ComponentType<P> | undefined;
  let wanted: Promise<void> | undefined;
  const want = () =>
    (wanted ??= load().then(
      (module) => void (Loaded = module.default),
      (error: unknown) => {
        // Asked again the next time.
        wanted = undefined;
        throw error;
      },
    ));
  function Part(props: P) {
    const [, arrived] = useState(!!Loaded);
    useEffect(() => {
      if (!Loaded) void want().then(() => arrived(true), () => toastError("That did not load. Check your connection and try again."));
    }, []);
    return Loaded ? <Loaded {...props} /> : null;
  }
  return Object.assign(Part, { preload: () => void want().catch(() => undefined) });
}
