import { useStore } from "../../data/store";
import { Skeleton } from "../../ui/Progress";
import { Onboarding } from "./Onboarding";
import { Settings } from "./Settings";
import { SignIn } from "./SignIn";
import "./account.css";

export default function Account() {
  const session = useStore((s) => s.session);
  const synced = useStore((s) => s.synced);
  const syncing = useStore((s) => s.syncing);
  const onboarded = useStore((s) => s.me.onboarded);
  if (session === "signedOut") return <SignIn />;
  // Whether this person is new is only known once the server has answered.
  if (!synced && syncing) {
    return (
      <div className="screen screen--narrow" aria-busy="true">
        <span className="visually-hidden">Loading your account</span>
        <Skeleton width={180} height={32} />
        <Skeleton height={240} radius={14} />
      </div>
    );
  }
  return synced && !onboarded ? <Onboarding /> : <Settings />;
}
