"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { confirmParking, getFreeSpots, getGuidance, getMyParking, getWalkRoute, getZones, park, startTrip } from "@/lib/api";
import { createDetector } from "@/lib/detection/detector";
import { replayTrack } from "@/lib/detection/replay";
import type { Guidance, LatLng, MustConfirm, PositionSample, Recommendation, WalkRoute, Zone } from "@/lib/types";
import styles from "./MapView.module.css";

type Place = { id: string; label: string; lat: number; lng: number };
type Flow = "home" | "guidance" | "confirm" | "navigation" | "parked";
type LineFeature = { type: "Feature"; properties: Record<string, never>; geometry: { type: "LineString"; coordinates: [number, number][] } };
type PointFeature = { type: "Feature"; properties: { id: string; opacity?: number }; geometry: { type: "Point"; coordinates: [number, number] } };
type ZoneFeature = { type: "Feature"; properties: { id: string; level: Zone["level"]; occupancy: number }; geometry: { type: "Polygon"; coordinates: [number, number][][] } };
const collection = <T,>(features: T[]) => ({ type: "FeatureCollection" as const, features });
const lineFeature = (route: WalkRoute): LineFeature => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route.coordinates } });

const CAR_SVG = `<svg viewBox="0 0 28 48" width="26" height="44" aria-hidden="true">
  <rect x="3" y="2" width="22" height="44" rx="8" fill="#2563eb" stroke="#fff" stroke-width="2"/>
  <path d="M7 14 Q14 9 21 14 L20 20 H8 Z" fill="#0f1b2d"/>
  <path d="M8 34 H20 L21 39 Q14 42 7 39 Z" fill="#0f1b2d" opacity=".8"/>
  <rect x="8" y="22" width="12" height="10" rx="2" fill="#3b82f6"/>
  <rect x="5" y="3.5" width="5" height="3" rx="1.5" fill="#fef9c3"/><rect x="18" y="3.5" width="5" height="3" rx="1.5" fill="#fef9c3"/>
</svg>`;

export default function MapView({ center }: { center: LatLng }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const userMarker = useRef<Marker | null>(null);
  const car = useRef({ frame: 0, heading: 0, lastMove: 0 });
  const [currentPosition, setCurrentPosition] = useState(center);
  const [mapReady, setMapReady] = useState(false);
  const [spotCount, setSpotCount] = useState(0);
  const [spotError, setSpotError] = useState("");
  const [carMessage, setCarMessage] = useState("");
  const [findingCar, setFindingCar] = useState(false);
  const [flow, setFlow] = useState<Flow>("home");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const [guidance, setGuidance] = useState<Guidance | null>(null);
  const [guidanceLoading, setGuidanceLoading] = useState(false);
  const [flowError, setFlowError] = useState("");
  const [busyRecommendation, setBusyRecommendation] = useState<number | null>(null);
  const [confirmation, setConfirmation] = useState<MustConfirm | null>(null);
  const [pendingTrip, setPendingTrip] = useState<{ id: string; target: LatLng } | null>(null);
  const [tripId, setTripId] = useState<string | null>(null);
  const [tripTarget, setTripTarget] = useState<LatLng | null>(null);
  const [driveRoute, setDriveRoute] = useState<LineFeature | null>(null);
  const [walkRoute, setWalkRoute] = useState<WalkRoute | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [parkedPosition, setParkedPosition] = useState<LatLng | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [selectedRecommendation, setSelectedRecommendation] = useState<number | null>(null);

  useEffect(() => {
    // URL state is only available in the browser; keep the server render deterministic.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsDemo(new URLSearchParams(window.location.search).get("demo") === "1");
  }, []);

  useEffect(() => {
    let active = true;
    const carState = car.current;
    let spotInterval: ReturnType<typeof setInterval> | undefined;
    let zoneInterval: ReturnType<typeof setInterval> | undefined;
    let moveTimer: ReturnType<typeof setTimeout> | undefined;
    let spotsLoading = false;
    let zonesLoading = false;
    let currentMap: Map | null = null;
    const fetchSpots = async () => {
      if (!currentMap || spotsLoading) return;
      spotsLoading = true;
      try {
        const c = currentMap.getCenter();
        const spots = await getFreeSpots({ lat: c.lat, lng: c.lng }, 800);
        if (!active) return;
        (currentMap.getSource("free-spots") as GeoJSONSource).setData(collection<PointFeature>(spots.map((spot) => ({ type: "Feature", properties: { id: spot.id, opacity: Math.max(0.35, 1 - spot.ageMinutes / 30) }, geometry: { type: "Point", coordinates: [spot.lng, spot.lat] } }))));
        setSpotCount(spots.length); setSpotError("");
      } catch (error) { if (active) setSpotError(error instanceof Error ? error.message : "Could not refresh nearby spots."); }
      finally { spotsLoading = false; }
    };
    const fetchZones = async () => {
      if (!currentMap || zonesLoading) return;
      zonesLoading = true;
      try {
        const c = currentMap.getCenter();
        const nextZones = await getZones({ lat: c.lat, lng: c.lng }, 1500);
        if (!active) return;
        (currentMap.getSource("parking-zones") as GeoJSONSource).setData(collection<ZoneFeature>(nextZones.map((zone) => ({ type: "Feature", properties: { id: zone.id, level: zone.level, occupancy: zone.occupancy }, geometry: { type: "Polygon", coordinates: zone.outline } }))));
        setZones(nextZones);
      } catch (error) { if (active) setSpotError(error instanceof Error ? error.message : "Could not load parking zones."); }
      finally { zonesLoading = false; }
    };
    void import("maplibre-gl").then((ml) => {
      if (!active || !container.current) return;
      ml.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
      currentMap = new ml.Map({ container: container.current, style: "https://tiles.openfreemap.org/styles/liberty", center: [center.lng, center.lat], zoom: 15 });
      map.current = currentMap;
      currentMap.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      const carElement = document.createElement("div");
      carElement.className = styles.carMarker; carElement.setAttribute("aria-label", "Your car"); carElement.innerHTML = CAR_SVG;
      userMarker.current = new ml.Marker({ element: carElement }).setLngLat([center.lng, center.lat]).addTo(currentMap);
      currentMap.on("load", () => {
        if (!active || !currentMap) return;
        currentMap.addSource("parking-zones", { type: "geojson", data: collection<ZoneFeature>([]) });
        currentMap.addLayer({ id: "zone-fill", type: "fill", source: "parking-zones", paint: { "fill-color": ["match", ["get", "level"], "free", "#22c55e", "filling", "#eab308", "packed", "#ef4444", "#22c55e"], "fill-opacity": 0.35 } });
        currentMap.addLayer({ id: "zone-lines", type: "line", source: "parking-zones", paint: { "line-color": ["match", ["get", "level"], "free", "#22c55e", "filling", "#eab308", "packed", "#ef4444", "#22c55e"], "line-width": 2.5 } });
        currentMap.addLayer({ id: "highlight-zones", type: "line", source: "parking-zones", filter: ["in", ["get", "id"], ["literal", []]], paint: { "line-color": ["match", ["get", "level"], "free", "#22c55e", "filling", "#eab308", "packed", "#ef4444", "#22c55e"], "line-width": 5 } });
        currentMap.addSource("free-spots", { type: "geojson", data: collection<PointFeature>([]) });
        currentMap.addLayer({ id: "free-spots", type: "circle", source: "free-spots", paint: { "circle-radius": 6, "circle-color": "#22c55e", "circle-opacity": ["get", "opacity"], "circle-stroke-color": "#eafff1", "circle-stroke-width": 1 } });
        currentMap.addSource("recommendations", { type: "geojson", data: collection<PointFeature>([]) });
        currentMap.addLayer({ id: "recommendations", type: "circle", source: "recommendations", paint: { "circle-radius": 8, "circle-color": "#22c55e", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
        currentMap.addSource("parked-car", { type: "geojson", data: collection<PointFeature>([]) });
        currentMap.addLayer({ id: "parked-car", type: "circle", source: "parked-car", paint: { "circle-radius": 10, "circle-color": "#3b82f6", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
        currentMap.addSource("walk-route", { type: "geojson", data: collection<LineFeature>([]) });
        currentMap.addLayer({ id: "walk-route", type: "line", source: "walk-route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#3b82f6", "line-width": 5, "line-dasharray": [1, 1.5] } });
        currentMap.addSource("drive-route", { type: "geojson", data: collection<LineFeature>([]) });
        currentMap.addLayer({ id: "drive-route", type: "line", source: "drive-route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#42d58a", "line-width": 5, "line-opacity": 0.9 } });
        setMapReady(true);
        void fetchSpots(); void fetchZones();
        spotInterval = setInterval(fetchSpots, 30_000);
        zoneInterval = setInterval(fetchZones, 30_000);
      });
      currentMap.on("moveend", () => { clearTimeout(moveTimer); moveTimer = setTimeout(() => { void fetchSpots(); void fetchZones(); }, 500); });
    }).catch((error: unknown) => { if (active) setSpotError(error instanceof Error ? error.message : "Could not load the map."); });
    return () => {
      active = false; if (spotInterval) clearInterval(spotInterval); if (zoneInterval) clearInterval(zoneInterval); clearTimeout(moveTimer);
      cancelAnimationFrame(carState.frame); userMarker.current?.remove(); currentMap?.remove(); map.current = null; userMarker.current = null;
    };
  }, [center]);

  useEffect(() => {
    if (!searchOpen || query.trim().length < 3) {
      // Clear stale results when the query becomes too short.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPlaces([]); setSearching(false); return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true); setFlowError("");
      try {
        const params = new URLSearchParams({ q: query.trim(), lat: String(currentPosition.lat), lon: String(currentPosition.lng), limit: "5" });
        const response = await fetch(`/api/places?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Place search is unavailable. Try again.");
        const data = await response.json() as { features?: { properties?: Record<string, string | number | undefined>; geometry?: { coordinates?: [number, number] } }[] };
        if (controller.signal.aborted) return;
        setPlaces((data.features ?? []).flatMap((feature, index) => {
          const coords = feature.geometry?.coordinates; if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return [];
          const p = feature.properties ?? {};
          const label = [p.name, p.street, p.city, p.state, p.country].filter((part): part is string => typeof part === "string" && !!part).filter((part, i, all) => all.indexOf(part) === i).join(", ");
          return [{ id: String(p.osm_id ?? `${coords[0]}-${coords[1]}-${index}`), label: label || "Unnamed place", lng: coords[0], lat: coords[1] }];
        }));
      } catch (error) { if (!controller.signal.aborted) setFlowError(error instanceof Error ? error.message : "Place search failed."); }
      finally { if (!controller.signal.aborted) setSearching(false); }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, searchOpen, currentPosition]);

  const closestZone = (rec: Recommendation) => zones
    .map((zone) => {
      const dLat = (zone.center.lat - rec.lat) * 111_000;
      const dLng = (zone.center.lng - rec.lng) * 111_000 * Math.cos(rec.lat * Math.PI / 180);
      return { zone, distance: Math.hypot(dLat, dLng) };
    })
    .filter(({ distance }) => distance <= 80)
    .sort((a, b) => a.distance - b.distance)[0]?.zone;
  useEffect(() => {
    if (!mapReady || !map.current) return;
    const recommendations = guidance?.recommendations ?? [];
    const source = map.current.getSource("recommendations") as GeoJSONSource;
    source.setData(collection<PointFeature>(recommendations.filter((rec) => !closestZone(rec)).map((rec, i) => ({ type: "Feature", properties: { id: String(i) }, geometry: { type: "Point", coordinates: [rec.lng, rec.lat] } }))));
    map.current.setFilter("highlight-zones", ["in", ["get", "id"], ["literal", recommendations.flatMap((rec) => { const zone = closestZone(rec); return zone ? [zone.id] : []; })]]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guidance, selectedPlace, mapReady, zones]);
  // Zones refresh on every map move; fitting here too would yank the camera back each time.
  useEffect(() => {
    if (!mapReady || !map.current || !guidance || !selectedPlace) return;
    const points = [selectedPlace, ...guidance.recommendations];
    const lngs = points.map((p) => p.lng); const lats = points.map((p) => p.lat);
    map.current.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: { top: 120, bottom: 300, left: 35, right: 35 }, maxZoom: 15, duration: 700 });
  }, [guidance, selectedPlace, mapReady]);

  const drawWalkRoute = (route: WalkRoute) => {
    setWalkRoute(route);
    if (!map.current || route.coordinates.length === 0) return;
    const lngs = route.coordinates.map(([lng]) => lng); const lats = route.coordinates.map(([, lat]) => lat);
    map.current.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: { top: 115, bottom: 210, left: 45, right: 45 }, maxZoom: 16, duration: 800 });
  };
  useEffect(() => {
    if (!mapReady || !map.current) return;
    (map.current.getSource("walk-route") as GeoJSONSource).setData(collection<LineFeature>(walkRoute ? [lineFeature(walkRoute)] : []));
    (map.current.getSource("drive-route") as GeoJSONSource).setData(collection<LineFeature>(driveRoute ? [driveRoute] : []));
    (map.current.getSource("parked-car") as GeoJSONSource).setData(collection<PointFeature>(parkedPosition ? [{ type: "Feature", properties: { id: "parked-car" }, geometry: { type: "Point", coordinates: [parkedPosition.lng, parkedPosition.lat] } }] : []));
  }, [mapReady, walkRoute, driveRoute, parkedPosition]);

  // Glide the car to each new GPS fix over the time since the last one, turning it to face the way it moved.
  const moveCar = (to: LatLng) => {
    const marker = userMarker.current; if (!marker) return;
    const state = car.current; const now = performance.now();
    const duration = Math.min(Math.max(now - state.lastMove, 50), 1200); state.lastMove = now;
    const from = marker.getLngLat();
    const east = (to.lng - from.lng) * Math.cos((to.lat * Math.PI) / 180), north = to.lat - from.lat;
    if (Math.hypot(east, north) > 0.000005) { // ignore GPS jitter under ~0.5 m
      const bearing = (Math.atan2(east, north) * 180) / Math.PI;
      state.heading += ((((bearing - state.heading) % 360) + 540) % 360) - 180; // shortest turn, no 350°→10° spin
      (marker.getElement().firstElementChild as HTMLElement | null)?.style.setProperty("transform", `rotate(${state.heading - (map.current?.getBearing() ?? 0)}deg)`);
    }
    cancelAnimationFrame(state.frame);
    const start = now;
    const step = (time: number) => {
      const t = Math.min(1, (time - start) / duration);
      marker.setLngLat([from.lng + (to.lng - from.lng) * t, from.lat + (to.lat - from.lat) * t]);
      if (t < 1) state.frame = requestAnimationFrame(step);
    };
    state.frame = requestAnimationFrame(step);
  };
  // Re-centre only when the car nears the screen edge, and never mid-animation, so the camera doesn't stutter.
  const followCar = (at: LatLng) => {
    const m = map.current; if (!m || m.isMoving()) return;
    const p = m.project([at.lng, at.lat]); const { clientWidth: w, clientHeight: h } = m.getContainer();
    if (p.x < w * 0.2 || p.x > w * 0.8 || p.y < h * 0.2 || p.y > h * 0.6) m.easeTo({ center: [at.lng, at.lat], zoom: Math.max(m.getZoom(), 15), duration: 600 });
  };
  useEffect(() => {
    if (flow !== "navigation" || !tripId || !tripTarget) return;
    let active = true; const detector = createDetector({ destination: tripTarget }); let watchId: number | undefined; let wakeLock: WakeLockSentinel | undefined; let stopReplay = () => {};
    void navigator.wakeLock?.request("screen").then((lock) => { if (active) wakeLock = lock; else void lock.release(); }).catch(() => {});
    const pushSample = (sample: PositionSample) => {
      if (!active) return;
      setCurrentPosition({ lat: sample.lat, lng: sample.lng }); moveCar(sample); followCar(sample);
      const event = detector.push(sample);
      if (event?.type === "parked") void park(event.at, event.confidence, tripId).then(async (saved) => {
        if (!active) return; const parked = { lat: saved.lat, lng: saved.lng }; setParkedPosition(parked); setFlow("parked");
        if (selectedPlace) try { setRouteLoading(true); drawWalkRoute(await getWalkRoute(parked, { lat: selectedPlace.lat, lng: selectedPlace.lng })); } catch (error) { setFlowError(error instanceof Error ? error.message : "Could not load the walking route."); } finally { setRouteLoading(false); }
      }).catch((error: unknown) => { if (active) setFlowError(error instanceof Error ? error.message : "Could not save your parking spot."); });
    };
    if (isDemo) void import("@/lib/detection/demo-track.json").then(({ default: track }) => { if (active) stopReplay = replayTrack(track, pushSample, 10); }).catch((error: unknown) => { if (active) setFlowError(error instanceof Error ? error.message : "Could not load the demo drive."); });
    else if (navigator.geolocation) watchId = navigator.geolocation.watchPosition(({ coords, timestamp }) => pushSample({ lat: coords.latitude, lng: coords.longitude, speed: coords.speed, accuracy: coords.accuracy, timestamp }), (error) => active && setFlowError(error.message || "Location tracking stopped."), { enableHighAccuracy: true, maximumAge: 1_000, timeout: 15_000 });
    else queueMicrotask(() => active && setFlowError("This browser cannot track your location."));
    return () => { active = false; if (watchId !== undefined) navigator.geolocation.clearWatch(watchId); stopReplay(); void wakeLock?.release(); };
  }, [flow, tripId, tripTarget, isDemo, selectedPlace]);

  useEffect(() => {
    if (flow !== "navigation" || !tripTarget) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRouteLoading(true); setFlowError("");
    const url = `https://router.project-osrm.org/route/v1/driving/${currentPosition.lng},${currentPosition.lat};${tripTarget.lng},${tripTarget.lat}?overview=full&geometries=geojson`;
    void fetch(url, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Could not load the driving route.");
      const data = await response.json() as { routes?: { geometry?: { coordinates?: [number, number][] } }[] };
      const coordinates = data.routes?.[0]?.geometry?.coordinates; if (!coordinates?.length) throw new Error("No driving route was found.");
      if (controller.signal.aborted) return;
      setDriveRoute({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } });
      const lngs = coordinates.map(([lng]) => lng); const lats = coordinates.map(([, lat]) => lat);
      map.current?.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: { top: 120, bottom: 220, left: 40, right: 40 }, maxZoom: 16, duration: 800 });
    }).catch((error: unknown) => { if (!controller.signal.aborted) setFlowError(error instanceof Error ? error.message : "Could not load the driving route."); }).finally(() => { if (!controller.signal.aborted) setRouteLoading(false); });
    return () => controller.abort();
  // The driving route is requested once when navigation starts, using the current location at that point.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow, tripTarget]);

  const findCar = async () => {
    setFindingCar(true); setCarMessage("");
    try { const parking = await getMyParking(); if (!parking) { setCarMessage("No saved car location yet."); return; } const pos = { lat: parking.lat, lng: parking.lng }; setParkedPosition(pos); map.current?.flyTo({ center: [pos.lng, pos.lat], zoom: 16, essential: true }); setCarMessage("Your car is here."); }
    catch (error) { setCarMessage(error instanceof Error ? error.message : "Could not find your car."); }
    finally { setFindingCar(false); }
  };
  const choosePlace = async (place: Place) => {
    setSelectedPlace(place); setSearchOpen(false); setPlaces([]); setGuidance(null); setWalkRoute(null); setDriveRoute(null); setSelectedRecommendation(null); setGuidanceLoading(true); setFlowError(""); setFlow("guidance");
    try { setGuidance(await getGuidance({ lat: place.lat, lng: place.lng })); } catch (error) { setFlowError(error instanceof Error ? error.message : "Could not load parking guidance."); } finally { setGuidanceLoading(false); }
  };
  const selectRecommendation = async (recommendation: Recommendation, index: number) => {
    if (!selectedPlace) return; setSelectedRecommendation(index); setFlowError(""); setRouteLoading(true);
    try { drawWalkRoute(await getWalkRoute({ lat: recommendation.lat, lng: recommendation.lng }, { lat: selectedPlace.lat, lng: selectedPlace.lng })); }
    catch (error) { setWalkRoute(null); setFlowError(error instanceof Error ? error.message : "Could not load the walking route."); }
    finally { setRouteLoading(false); }
  };
  const chooseRecommendation = async (recommendation: Recommendation, index: number) => {
    const target = { lat: recommendation.lat, lng: recommendation.lng }; setBusyRecommendation(index); setFlowError("");
    try {
      const trip = await startTrip(currentPosition, target); setTripId(trip.tripId); setTripTarget(target); setDriveRoute(null); setParkedPosition(null); setWalkRoute(null);
      if (trip.mustConfirm) { setPendingTrip({ id: trip.tripId, target }); setConfirmation(trip.mustConfirm); setFlow("confirm"); } else setFlow("navigation");
    } catch (error) { setFlowError(error instanceof Error ? error.message : "Could not start the trip."); } finally { setBusyRecommendation(null); }
  };
  const answerConfirmation = async (answer: boolean) => {
    if (!confirmation || !pendingTrip) return; setBusyRecommendation(-1); setFlowError("");
    try { await confirmParking(confirmation.parking.id, answer); setConfirmation(null); setFlow("navigation"); }
    catch (error) { setFlowError(error instanceof Error ? error.message : "Could not save your answer."); } finally { setBusyRecommendation(null); }
  };

  return <main className={styles.screen}>
    <div ref={container} className={styles.map} aria-label="Map showing your location and nearby free parking" />
    <header className={styles.header}><div className={styles.brand}><span className={styles.brandMark}>R</span><span>RIGHT THERE</span></div><p className={styles.spotCount}>{spotError ? "Spots unavailable" : `${spotCount} nearby spots`}</p>{isDemo && <span className={styles.demoBadge}>DEMO</span>}</header>
    <div className={styles.zoneLegend} aria-label="Parking zone occupancy"><span><i className={styles.freeDot} />Free</span><span><i className={styles.fillingDot} />Filling fast</span><span><i className={styles.packedDot} />Packed</span></div>
    {flow === "home" && <>
      <button className={styles.searchButton} onClick={() => setSearchOpen(true)}>Where are you going?</button>
      {searchOpen && <section className={styles.searchPanel} aria-label="Search destinations"><div className={styles.searchRow}><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search a place" aria-label="Search a destination" /><button onClick={() => { setSearchOpen(false); setQuery(""); }}>Close</button></div>{searching && <p className={styles.searchHint}>Searching places…</p>}{!searching && query.trim().length >= 3 && places.length === 0 && !flowError && <p className={styles.searchHint}>No places found.</p>}{places.map((place) => <button key={place.id} className={styles.placeResult} onClick={() => void choosePlace(place)}>{place.label}</button>)}{flowError && <p className={styles.panelError} role="alert">{flowError}</p>}</section>}
      <button className={styles.carButton} onClick={() => void findCar()} disabled={findingCar}>{findingCar ? "Finding your car…" : "Where’s my car?"}</button>{carMessage && <p className={styles.message} role="status">{carMessage}</p>}
    </>}
    {flow === "guidance" && <section className={styles.sheet} aria-label="Parking guidance" aria-live="polite"><div className={styles.sheetTop}><span className={styles.modeBadge}>{guidance?.mode ?? "finding"}</span><button className={styles.textButton} onClick={() => { setWalkRoute(null); setDriveRoute(null); setSelectedRecommendation(null); setFlow("home"); setSearchOpen(true); setQuery(selectedPlace?.label ?? ""); }}>Change</button></div><p className={styles.destinationLabel}>{selectedPlace?.label}</p><h2>{guidance?.message ?? (guidanceLoading ? "Finding a place to park…" : "Parking guidance")}</h2>{guidance?.recommendations.length === 0 && <p className={styles.searchHint}>No recommendations for this destination yet.</p>}<div className={styles.recommendations}>{guidance?.recommendations.map((rec, i) => <article className={`${styles.recommendation} ${selectedRecommendation === i ? styles.selectedRecommendation : ""}`} key={`${rec.lat}-${rec.lng}-${i}`}><button className={styles.recommendationSelect} onClick={() => void selectRecommendation(rec, i)} aria-pressed={selectedRecommendation === i}><strong>{selectedRecommendation === i && walkRoute ? `${walkRoute.minutes} min walk` : `${rec.walkMinutes} min walk`}</strong><p>{rec.reason}</p>{selectedRecommendation === i && routeLoading && <small>Finding walking route…</small>}</button><button className={styles.navigateButton} onClick={() => void chooseRecommendation(rec, i)} disabled={busyRecommendation !== null}>{busyRecommendation === i ? "Starting…" : "Navigate"}</button></article>)}</div>{flowError && <p className={styles.panelError} role="alert">{flowError}</p>}</section>}
    {flow === "confirm" && confirmation && <section className={styles.blockingOverlay} role="dialog" aria-modal="true" aria-labelledby="confirm-title"><div className={styles.confirmCard}><span className={styles.eyebrow}>QUICK PARKING CHECK</span><h1 id="confirm-title">{confirmation.question === "parked_here" ? "Did you park here?" : "Did you move your car from here?"}</h1><p className={styles.copy}>This helps keep parking information accurate for everyone.</p><div className={styles.answerButtons}><button className={styles.navigateButton} onClick={() => void answerConfirmation(true)} disabled={busyRecommendation !== null}>Yes</button><button className={styles.answerNo} onClick={() => void answerConfirmation(false)} disabled={busyRecommendation !== null}>No</button></div>{flowError && <p className={styles.panelError} role="alert">{flowError}</p>}</div></section>}
    {flow === "navigation" && <section className={styles.navCard} aria-live="polite"><span className={styles.navLabel}>{isDemo ? "DEMO DRIVE" : "NAVIGATING"}</span><strong>{routeLoading ? "Finding your route…" : "Follow the route to your parking spot"}</strong><p>Keep Right There open. We’ll remember where you park.</p>{flowError && <p className={styles.panelError} role="alert">{flowError}</p>}</section>}
    {flow === "parked" && <section className={styles.parkedCard} aria-live="polite"><span className={styles.parkedIcon}>🚗</span><div><strong>Parked. We’ll remember this.</strong><p>Your spot has been saved.</p>{walkRoute && <p>{walkRoute.minutes} min walk to {selectedPlace?.label}</p>}{routeLoading && <p>Finding walking route…</p>}</div><button className={styles.textButton} onClick={() => { setFlow("home"); setGuidance(null); setDriveRoute(null); }}>Done</button></section>}
    {flowError && flow === "home" && !searchOpen && <p className={styles.error} role="status">{flowError}</p>}{spotError && <p className={styles.error} role="status">{spotError}</p>}
  </main>;
}
