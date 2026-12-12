/**
 * Where the water panels mount. The owner of web/components/water/ replaces this body
 * with those components; nothing else on the audit desk needs to change.
 */
export default function WaterSlot() {
  return (
    <section className="rail-part water-slot">
      <h2>Water panels</h2>
      <p>Terrain, contour and flow layers, the lake timeline and drain profiles are being built. They will appear here.</p>
    </section>
  );
}
