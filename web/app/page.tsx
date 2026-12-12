import MapView from "@/components/MapView";

export default function Home() {
  return (
    <main>
      <MapView />
      <aside className="panel">
        <h1>GeoAudit</h1>
        <p>Claim box, audit log and verdict cards go here.</p>
      </aside>
    </main>
  );
}
