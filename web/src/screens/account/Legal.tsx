// Drafts, not yet approved: before launch the owner reviews them and fills in the bracketed lines (who is responsible,
// contact, price, age, liability, law). Every statement here must match what the app and infra/ really do.
import { Button } from "../../ui/Button";
import { Sheet } from "../../ui/Sheet";

export type LegalDoc = "privacy" | "terms";

function Privacy() {
  return (
    <>
      <h3>What is kept</h3>
      <ul>
        <li>Your email address. Your password is held by the sign-in service in scrambled form; the app never sees it.</li>
        <li>That you agreed to these words, which version, and when.</li>
        <li>The photos you add, the cut-outs made from them, and what each piece is: type, colour, fabric and so on.</li>
        <li>Outfits you save, like or pass on, what you mark as worn, and your settings.</li>
        <li>How many photos you add each day, so that limits work, and the day you last used the app.</li>
      </ul>
      <h3>What the people who run Wardrobe see</h3>
      <p>
        Their page lists your email address, when you joined, the day you last used the app and whether your account is
        paused. It does not show your clothes, photos, outfits or settings. They can invite people by email, and pause or
        delete an account.
      </p>
      <h3>Your photos</h3>
      <p>
        Your phone makes each photo smaller before sending it, which removes where it was taken. Photos are stored
        privately, and the app shows them only to you. Photograph clothes, not people.
      </p>
      <h3>Where they are processed</h3>
      <p>
        On Amazon Web Services in the European Union. The background is cut away there, and an AI model (Claude, through
        Amazon Bedrock, within the EU) looks at the cut-out to fill in what the piece is. You can correct what it says.
      </p>
      <h3>Weather, only if you switch it on</h3>
      <p>
        Your position is rounded to about 11 km before it leaves your phone. Our server asks MET Norway for the weather
        there, without telling it who you are.
      </p>
      <h3>On your phone</h3>
      <p>
        A copy of your wardrobe and your sign-in are kept in the browser so the app opens quickly and works offline.
        Signing out removes them. Cookies are used only to show your own pictures. There are no adverts, no analytics and
        no tracking.
      </p>
      <h3>How long</h3>
      <ul>
        <li>Your wardrobe is kept until you delete it.</li>
        <li>Deleting a piece removes its pictures. A note that it was deleted is kept for 90 days.</li>
        <li>Database backups are kept for up to 35 days, and technical logs, without photos or email, for 14 days.</li>
        <li>A copy you ask to download is removed after a day.</li>
        <li>Deleting your account removes your photos, wardrobe and sign-in. A random number and two dates remain.</li>
      </ul>
      <h3>Your choices</h3>
      <p>
        Under Account you can download a copy of everything and delete your account. If your account is paused you cannot
        log in: ask us for the copy, or to delete it.
      </p>
      <p>[To be added by the owner: who is responsible, how to reach them, and where to complain.]</p>
    </>
  );
}

function Terms() {
  return (
    <>
      <h3>The service</h3>
      <p>
        Wardrobe keeps a record of your clothes and suggests outfits. Suggestions are only suggestions. The service is
        provided as it is, may change or be unavailable, and may close. If it closes, you will have time to download a copy.
      </p>
      <h3>Your photos</h3>
      <p>
        Your photos stay yours. You allow them to be stored and processed only to run the app for you. Add only photos you
        may use: your own clothes, no other people, nothing unlawful.
      </p>
      <h3>Limits and fair use</h3>
      <p>
        An account holds up to 1,500 pieces and takes up to 800 photos a day. Accounts that misuse the service or try to
        reach other people's data may be paused or closed.
      </p>
      <h3>Leaving</h3>
      <p>You can delete your account at any time under Account.</p>
      <p>[To be added by the owner: who provides the service, price if any, minimum age, liability and which law applies.]</p>
    </>
  );
}

export function Legal({ doc, onClose }: { doc: LegalDoc | null; onClose(): void }) {
  return (
    <Sheet open={!!doc} onClose={onClose} title={doc === "terms" ? "Terms" : "Privacy notice"}>
      <div className="acct-legal">
        {doc === "terms" ? <Terms /> : <Privacy />}
        <Button onClick={onClose}>Done</Button>
      </div>
    </Sheet>
  );
}
