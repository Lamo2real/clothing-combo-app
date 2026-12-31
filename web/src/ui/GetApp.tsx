// Getting the app (docs/CONTRACTS.md section 8). GetAppOffer: one quiet line on a computer's front page, gone once the
// app is installed or put off. GetAppSection: in Account, on every device, where it can always be found again.
import { useEffect, useState } from "react";
import { detectOs, planFor, type DeviceOs, type DownloadManifest, type Plan } from "../app/device";
import { notNow, promptInstall, setInstalled, useInstall, userAgent } from "../app/install";
import { Button, IconButton } from "./Button";
import { Icon } from "./icons";
import { Row, Rows } from "./Row";
import { Sheet } from "./Sheet";
import { toastError } from "./toast";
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

const installAsked = () => promptInstall().catch(() => (toastError("The app could not be installed"), false));

/** The installer for this computer. A download alone is not an install, so the person says when it is. */
function Download({ plan, main }: { plan: Extract<Plan, { kind: "download" }>; main?: boolean }) {
  const [started, setStarted] = useState(false);
  return (
    <div className="getapp__do">
      <a className={`btn btn--${main ? "primary" : "outlined"} getapp__link`} data-press="" href={plan.file.path} download
        onClick={() => setStarted(true)}>
        {main && <Icon name="download" size={20} />}
        {main ? `Download for ${NAME[plan.os]}` : `Get the ${NAME[plan.os]} app`}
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

/** A row that opens the Home Screen steps. */
function HomeScreen({ plan }: { plan: Extract<Plan, { kind: "ios-steps" | "android-steps" }> }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Row icon="download" label="Add to Home Screen" onClick={() => setAsking(true)} />
      <Sheet open={asking} onClose={() => setAsking(false)} title="Add to Home Screen">
        <div className="getapp__do">
          <Steps plan={plan} />
          <Button variant="primary" icon="check" onClick={() => setInstalled(true)}>It's on my phone</Button>
        </div>
      </Sheet>
    </>
  );
}

const planHere = (manifest: DownloadManifest | null, canPrompt: boolean) => planFor(currentOs(), manifest, canPrompt, userAgent());

function Offer({ manifest, canPrompt }: { manifest: DownloadManifest | null; canPrompt: boolean }) {
  const os = currentOs();
  const plan = planHere(manifest, canPrompt);
  // A phone's first view is the outfit: the app is a row in Account there.
  if (os === "ios" || os === "android" || (plan?.kind !== "download" && plan?.kind !== "prompt")) return null;
  return (
    <aside className="getapp" aria-label="Get the app">
      {plan.kind === "download" ? <Download plan={plan} /> : <Button onClick={installAsked}>Install app</Button>}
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
    <Rows title="Get the app">
      {installed && <Row icon="check" label={inApp ? "You are using the app" : "You have the app"} />}
      {installed && !inApp && <Row icon="retry" label="Show how to get it again" chevron onClick={() => setInstalled(false)} />}
      {mine?.kind === "download" && <Download plan={mine} main />}
      {mine?.kind === "prompt" && <Row icon="download" label="Install app" chevron onClick={installAsked} />}
      {(mine?.kind === "ios-steps" || mine?.kind === "android-steps") && <HomeScreen plan={mine} />}
      {others.map(({ os, file }) => (
        <a key={os} className="row" data-press="" href={file.path} download>
          <Icon name="download" />
          <span className="row__text">Download for {NAME[os]}</span>
          <span className="row__end"><Icon name="download" size={20} /></span>
        </a>
      ))}
    </Rows>
  );
}
