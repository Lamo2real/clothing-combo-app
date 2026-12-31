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
      <div className="screen screen--narrow acct-wait" aria-busy="true">
        <span className="visually-hidden">Loading your account</span>
        <Skeleton width={120} height={28} />
        {[60, 45, 55, 40, 50].map((width) => <Skeleton key={width} width={`${width}%`} height={20} />)}
      </div>
    );
  }
  return synced && !onboarded ? <Onboarding /> : <Settings />;
}
