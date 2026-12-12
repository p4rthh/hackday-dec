/** An elevation profile drawn from measured points. Nothing is smoothed or added. */
export default function Profile({
  points,
  uphill = [],
  label,
}: {
  points: { distance_m: number; elevation_m: number }[];
  uphill?: { from_m: number; to_m: number }[];
  label: string;
}) {
  const width = 320;
  const height = 96;
  const length = points[points.length - 1].distance_m;
  const low = Math.min(...points.map((p) => p.elevation_m));
  const high = Math.max(...points.map((p) => p.elevation_m));
  const at = (p: { distance_m: number; elevation_m: number }) =>
    `${((p.distance_m / length) * width).toFixed(1)} ${(height - 10 - ((p.elevation_m - low) / (high - low || 1)) * (height - 22)).toFixed(1)}`;
  const line = `M${points.map(at).join(" L")}`;
  return (
    <figure className="profile">
      <figcaption>{label}</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
        <path className="profile-area" d={`${line} L${width} ${height} L0 ${height}Z`} />
        <path className="profile-line" d={line} />
        {uphill.map((segment) => (
          <path
            key={segment.from_m}
            className="profile-uphill"
            d={`M${points
              .filter((p) => p.distance_m >= segment.from_m && p.distance_m <= segment.to_m)
              .map(at)
              .join(" L")}`}
          />
        ))}
      </svg>
      <p className="num">
        <span>0 m</span>
        <span>
          heights {low.toFixed(1)} to {high.toFixed(1)} m
        </span>
        <span>{Math.round(length)} m</span>
      </p>
    </figure>
  );
}
