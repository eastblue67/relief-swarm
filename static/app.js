/* Relief Swarm command map. Progressive enhancement: without this file
   (or offline), the server-rendered SVG map stays visible. */
(function () {
  if (!window.L) return;
  try {
    var dataEl = document.getElementById("mapdata");
    if (!dataEl) return;
    var data = JSON.parse(dataEl.textContent);
    var el = document.getElementById("livemap");
    if (!el) return;
    el.hidden = false;
    var staticMap = document.getElementById("staticmap");
    if (staticMap) staticMap.hidden = true;

    var pts = data.shelters.concat(data.depots, data.vehicles);
    var lats = pts.map(function (p) { return p.lat; });
    var lngs = pts.map(function (p) { return p.lng; });
    var map = L.map("livemap").fitBounds([
      [Math.min.apply(null, lats) - 0.03, Math.min.apply(null, lngs) - 0.03],
      [Math.max.apply(null, lats) + 0.03, Math.max.apply(null, lngs) + 0.03]
    ]);
    var tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      { maxZoom: 15, attribution: "&copy; OpenStreetMap" });
    tiles.on("tileerror", function () {
      el.hidden = true;
      if (staticMap) staticMap.hidden = false;
    });
    tiles.addTo(map);
    data.shelters.forEach(function (s) {
      L.circleMarker([s.lat, s.lng], { radius: 9, color: "#3ddc97" })
        .bindPopup("<b>" + s.name + "</b><br>need level " + s.need).addTo(map);
    });
    data.depots.forEach(function (d) {
      L.marker([d.lat, d.lng]).bindPopup("<b>" + d.name + "</b><br>supply depot").addTo(map);
    });
    data.vehicles.forEach(function (v) {
      L.circleMarker([v.lat, v.lng], {
        radius: 6, color: v.status === "en-route" ? "#ff7b3d" : "#ffb02e"
      }).bindPopup("<b>" + v.name + "</b><br>" + v.status).addTo(map);
    });
    if (data.storm && data.storm.lat) {
      L.circle([data.storm.lat, data.storm.lng], {
        radius: data.storm.radius_km * 1000, color: "#ff4d6d", fillOpacity: 0.2
      }).bindPopup("<b>Storm cell</b>").addTo(map);
    }
    data.routes.forEach(function (r) {
      L.polyline([r.from, r.to], { color: "#3ddc97", dashArray: "8 6" })
        .bindPopup("<b>" + r.code + "</b>").addTo(map);
    });

    document.querySelectorAll("form[data-confirm]").forEach(function (form) {
      form.addEventListener("submit", function (ev) {
        if (!window.confirm(form.getAttribute("data-confirm"))) ev.preventDefault();
      });
    });
  } catch (e) { /* keep the static SVG map */ }
})();
