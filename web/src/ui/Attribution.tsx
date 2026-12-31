// MET Norway's data is free to use with credit and a link to its licence.
export function WeatherAttribution({ text }: { text?: string }) {
  return (
    <p className="caption">
      {text || "Based on data from MET Norway (CC BY 4.0)"}.{" "}
      <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">Read the licence</a>
    </p>
  );
}
