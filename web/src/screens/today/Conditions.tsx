// Weather and occasion: one compact control that opens a sheet.
import { useState } from "react";
import { store, useStore } from "../../data/store";
import type { Occasion, Weather } from "../../shared/types";
import { Button, Chip, Icon, Sheet, Switch, toastError } from "../../ui";
import { WeatherAttribution } from "../../ui/Attribution";
import { attempt, OCCASIONS, WEATHERS } from "./words";

/** What is assumed until the weather is known. */
export const MILD: Weather = { tempC: 15, rain: false };

export function Conditions() {
  const [open, setOpen] = useState(false);
  const weather = useStore((s) => s.weather);
  const occasion = useStore((s) => s.me.settings.occasion);
  const place = useStore((s) => s.me.settings.place);
  const tempC = weather?.tempC ?? MILD.tempC;
  const rain = weather?.rain ?? false;

  const byHand = async (next: Weather) => {
    // A forecast would win over a choice made by hand.
    if (place) await store.updateSettings({ place: null });
    await store.setHandWeather(next);
  };
  const locate = () => new Promise<boolean>((resolve) => {
    const refused = () => {
      toastError("Your location is not available, choose the weather above");
      resolve(false);
    };
    if (!navigator.geolocation) return refused();
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve(attempt(
        store.updateSettings({ place: { lat: coords.latitude, lon: coords.longitude } }),
        "Your location could not be saved on this device",
      )),
      refused,
      { maximumAge: 3600_000, timeout: 10_000 },
    );
  });
  // The nearest of the named temperatures, so a forecast or an older choice still shows as one of them.
  const nearest = WEATHERS.reduce((a, b) => (Math.abs(b.tempC - tempC) < Math.abs(a.tempC - tempC) ? b : a));

  return (
    <>
      <button type="button" className="conditions" data-press="" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name={rain ? "rain" : "sun"} size={16} />
        {/* One small line: the icon says rain or dry, and that no weather is set yet. */}
        {weather ? (
          <span className="conditions__temp count">
            {Math.round(tempC)}°<span className="visually-hidden">, {rain ? "rain" : "dry"}</span>
          </span>
        ) : <span className="visually-hidden">Set weather</span>}
        <span className="conditions__dot" aria-hidden="true">·</span>
        <span className="conditions__occasion">{OCCASIONS[occasion]}</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Weather and occasion">
        <div className="today-sheet">
          <div role="group" aria-label="Occasion">
            <h3 className="rows__title">Occasion</h3>
            <div className="chips">
              {(Object.keys(OCCASIONS) as Occasion[]).map((o) => (
                <Chip key={o} pressed={o === occasion} onClick={() => void store.updateSettings({ occasion: o })}>
                  {OCCASIONS[o]}
                </Chip>
              ))}
            </div>
          </div>
          <div role="group" aria-label="Weather">
            <h3 className="rows__title">Weather</h3>
            <div className="today-sheet__grid">
              {WEATHERS.map((w) => (
                <Chip key={w.label} pressed={!!weather && w === nearest} onClick={() => void byHand({ tempC: w.tempC, rain })}>
                  {w.label} <span className="count">{w.tempC}°</span>
                </Chip>
              ))}
            </div>
            <Switch label="Rain" checked={rain} onChange={(next) => void byHand({ tempC, rain: next })} />
          </div>
          {place ? (
            weather?.source === "met-norway" ? <WeatherAttribution text={weather.attribution} /> : <p className="caption">Waiting for the local forecast.</p>
          ) : (
            <Button onClick={locate}>Use my location</Button>
          )}
          <Button variant="primary" onClick={() => setOpen(false)}>Done</Button>
        </div>
      </Sheet>
    </>
  );
}
