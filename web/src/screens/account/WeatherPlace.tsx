// The place for the forecast. Off until asked for, and said plainly what happens with it.
import { useState } from "react";
import { store, useStore } from "../../data/store";
import { WeatherAttribution } from "../../ui/Attribution";
import { Button } from "../../ui/Button";

export function WeatherPlace() {
  const place = useStore((s) => s.me.settings.place);
  const weather = useStore((s) => s.weather);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const failed = (denied: boolean) => {
    setBusy(false);
    setProblem(denied
      ? "Location is blocked for this site. Allow it in your browser settings, or choose the weather on Today."
      : "Your position could not be found. Try again, or choose the weather on Today.");
  };
  const locate = () => {
    setProblem(undefined);
    if (!navigator.geolocation) return failed(false);
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setBusy(false);
        void store.updateSettings({ place: { lat: coords.latitude, lon: coords.longitude } });
      },
      (error) => failed(error.code === error.PERMISSION_DENIED),
      { maximumAge: 3600_000, timeout: 10_000 },
    );
  };

  return (
    <section aria-labelledby="weather">
      <h2 id="weather" className="title">Weather</h2>
      <p className="secondary">
        Outfits can follow the forecast where you are. Your position is rounded to about 11 km before it leaves this phone,
        saved with your settings, and used to get the weather from MET Norway. It is off unless you switch it on.
      </p>
      {place ? (
        <>
          <p role="status">
            {weather?.source === "met-norway"
              ? `${Math.round(weather.tempC)}° and ${weather.rain ? "rain" : "dry"} where you are.`
              : "On. The forecast arrives when you are online."}
          </p>
          {weather?.source === "met-norway" && <WeatherAttribution text={weather.attribution} />}
          <div className="settings__row">
            <Button busy={busy} onClick={locate}>Update my place</Button>
            <Button onClick={() => void store.updateSettings({ place: null })}>Switch off</Button>
          </div>
        </>
      ) : (
        <div><Button busy={busy} onClick={locate}>Use my location</Button></div>
      )}
      {problem && <p className="acct-problem" role="alert">{problem}</p>}
    </section>
  );
}
