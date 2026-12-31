// The place for the forecast. Off until asked for, and said plainly what happens with it.
import { store, useStore } from "../../data/store";
import { WeatherAttribution } from "../../ui/Attribution";
import { Row, Rows } from "../../ui/Row";
import { toastError } from "../../ui/toast";

const failed = (denied: boolean) => {
  toastError(denied
    ? "Location is blocked for this site. Allow it in your browser settings, or choose the weather on Today."
    : "Your position could not be found. Try again, or choose the weather on Today.", { duration: 8000 });
  return false;
};

/** Answers false when there is no position, so the row shows that it did not work. */
function locate(): Promise<boolean> {
  if (!navigator.geolocation) return Promise.resolve(failed(false));
  return new Promise((done) =>
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        void store.updateSettings({ place: { lat: coords.latitude, lon: coords.longitude } });
        done(true);
      },
      (error) => done(failed(error.code === error.PERMISSION_DENIED)),
      { maximumAge: 3600_000, timeout: 10_000 },
    ));
}

export function WeatherPlace() {
  const place = useStore((s) => s.me.settings.place);
  const weather = useStore((s) => s.weather);
  const forecast = weather?.source === "met-norway" ? weather : null;

  return (
    <Rows title="Weather">
      <Row
        icon="pin"
        label="Use my location"
        hint={place ? undefined : "Rounded to about 11 km, for the forecast"}
        checked={!!place}
        onChange={(on) => (on ? locate() : store.updateSettings({ place: null }))}
      />
      {place && (
        <>
          <Row icon={forecast?.rain ? "rain" : "sun"} label="Where you are"
            value={<span role="status">{forecast ? `${Math.round(forecast.tempC)}°, ${forecast.rain ? "rain" : "dry"}` : "When online"}</span>} />
          <Row icon="retry" label="Update my place" chevron onClick={locate} />
          <p className="meta">
            Your position is rounded to about 11 km before it leaves this device, saved with your settings and used to get the
            forecast from MET Norway.
          </p>
        </>
      )}
      {forecast && <WeatherAttribution text={forecast.attribution} />}
    </Rows>
  );
}
