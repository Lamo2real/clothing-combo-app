// Getting the app (docs/CONTRACTS.md section 8). GetAppOffer: one quiet line on the front page, gone once the app is
// installed or put off. GetAppSection: the same in Account, where it can always be found again.
import { useEffect, useState } from "react";
import { detectOs, planFor, type DeviceOs, type DownloadManifest, type Plan } from "../app/device";
import { notNow, promptInstall, setInstalled, useInstall, userAgent } from "../app/install";
import { Button, IconButton } from "./Button";
import { Sheet } from "./Sheet";
import "./GetApp.css";

const NAME = { mac: "Mac", windows: "Windows" } as const;
/** The apps are not signed with Apple or Microsoft, so the first open asks once more. */
const FIRST_OPEN = {
  mac: "If your Mac will not open it: System Settings, Privacy & Security, Open Anyway.",
  windows: "If Windows warns you: More info, then Run anyway.",
} as const;
/** The front page shows the outfit first. */
const AFTER_OUTFIT_MS = 1200;

function currentOs(): DeviceOs {
  const agent = userAgent();
  if (!agent) return "other";
  const { userAgentData, maxTouchPoints } = navigator as Navigator & { userAgentData?: { platform?: string } };
  return detectOs({ userAgent: agent, platform: userAgentData?.platform, maxTouchPoints });
}

function steps(plan: Extract<Plan, { kind: "ios-steps" | "android-steps" }>): string[] {
  if (plan.kind === "android-steps") {
    return plan.samsung
      ? ["Open the menu (three lines).", "Tap Add page to, then Home screen.", "Tap Add."]
      : ["Open the menu (three dots).", "Tap Install app or Add to Home screen.", "Tap Install."];
  }
  const add = ["Tap Add to Home Screen.", "Tap Add."];
  if (plan.way === "chrome") return ["Tap Share, beside the address.", ...add];
  if (plan.way === "safari") return ["Tap Share. You may find it under the menu beside the address.", ...add];
  return ["Open this page in Safari.", "Tap Share.", ...add];
}

function Steps({ plan }: { plan: Extract<Plan, { kind: "ios-steps" | "android-steps" }> }) {
  return (
    <ol className="getapp__steps">
      {steps(plan).map((step) => <li key={step}>{step}</li>)}
    </ol>
  );
}

/** A download, the browser's install, or the Home Screen steps. */
function Action({ plan, main }: { plan: Plan; main?: boolean }) {
  const [asking, setAsking] = useState(false);
  const [started, setStarted] = useState(false);
  if (plan.kind === "download") {
    return (
      <div className="getapp__do">
        <a className="btn btn--outlined getapp__link" data-press="" href={plan.file.path} download onClick={() => setStarted(true)}>
          Get the {NAME[plan.os]} app
        </a>
        {started && (
          <>
            <p className="getapp__note" role="status">Open the file when it has downloaded. {FIRST_OPEN[plan.os]}</p>
            <Button variant="quiet" icon="check" onClick={() => setInstalled(true)}>I installed it</Button>
          </>
        )}
      </div>
    );
  }
  if (plan.kind === "prompt") {
    return <Button onClick={() => void promptInstall().catch(() => undefined)}>Install app</Button>;
  }
  const have = <Button variant={main ? "quiet" : "primary"} icon="check" onClick={() => setInstalled(true)}>It's on my phone</Button>;
  if (main) {
    return (
      <div className="getapp__do">
        <Steps plan={plan} />
        {have}
      </div>
    );
  }
  return (
    <>
      <Button onClick={() => setAsking(true)}>Add to Home Screen</Button>
      <Sheet open={asking} onClose={() => setAsking(false)} title="Add to Home Screen">
        <div className="getapp__do">
          <Steps plan={plan} />
          {have}
        </div>
      </Sheet>
    </>
  );
}

const planHere = (manifest: DownloadManifest | null, canPrompt: boolean) => planFor(currentOs(), manifest, canPrompt, userAgent());

function Offer({ manifest, canPrompt }: { manifest: DownloadManifest | null; canPrompt: boolean }) {
  const plan = planHere(manifest, canPrompt);
  if (!plan) return null;
  return (
    <aside className="getapp" aria-label="Get the app">
      <Action plan={plan} />
      <IconButton icon="close" label="Not now" onClick={notNow} />
    </aside>
  );
}

export function GetAppOffer() {
  const { installed, later, manifest, canPrompt } = useInstall();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), AFTER_OUTFIT_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!ready || installed || later || manifest === undefined) return null;
  return <Offer manifest={manifest} canPrompt={canPrompt} />;
}

export function GetAppSection() {
  const { installed, inApp, manifest, canPrompt } = useInstall();
  const plan = planHere(manifest ?? null, canPrompt);
  if (manifest === undefined) return null;
  // Inside the app there is nothing to get, and its window cannot save a download.
  const mine = inApp || installed ? null : plan;
  // A phone cannot install a computer's file, so it is not shown one.
  const os = currentOs();
  const others = inApp || os === "ios" || os === "android" ? [] : (["mac", "windows"] as const).flatMap((os) => {
    const file = manifest?.files[os];
    return file && !(mine?.kind === "download" && mine.os === os) ? [{ os, file }] : [];
  });
  if (!installed && !mine && !others.length) return null;
  return (
    <section aria-labelledby="getapp-title">
      <h2 id="getapp-title" className="title">Get the app</h2>
      {installed && <p>{inApp ? "You are using the app." : "You have the app."}</p>}
      {installed && !inApp && <Button variant="quiet" onClick={() => setInstalled(false)}>Show how to get it again</Button>}
      {mine && <Action plan={mine} main />}
      {others.map(({ os, file }) => (
        <a key={os} className="btn btn--quiet getapp__link" href={file.path} download>Download for {NAME[os]}</a>
      ))}
    </section>
  );
}
