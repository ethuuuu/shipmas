"use client";

import { useEffect, useRef, useState } from "react";
import type { Map, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { confirmParking, getFreeSpots, getGuidance, getMyParking, park, startTrip } from "@/lib/api";
import { createDetector } from "@/lib/detection/detector";
import { replayTrack } from "@/lib/detection/replay";
import type { Guidance, LatLng, MustConfirm, PositionSample, Recommendation } from "@/lib/types";
import styles from "./MapView.module.css";

type Place = { id: string; label: string; lat: number; lng: number };
type Flow = "home" | "guidance" | "confirm" | "navigation" | "parked";
type RouteLine = {
  type: "Feature";
  properties: Record<string, never>;
  geometry: { type: "LineString"; coordinates: [number, number][] };
};

export default function MapView({ center }: { center: LatLng }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const userMarker = useRef<Marker | null>(null);
  const spotMarkers = useRef<Marker[]>([]);
  const recommendationMarkers = useRef<Marker[]>([]);
  const carMarker = useRef<Marker | null>(null);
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
  const [route, setRoute] = useState<RouteLine | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [parkedPosition, setParkedPosition] = useState<LatLng | null>(null);

  useEffect(() => {
    setIsDemo(new URLSearchParams(window.location.search).get("demo") === "1");
  }, []);

  useEffect(() => {
    let active = true;
    let interval: ReturnType<typeof setInterval> | undefined;
    let loading = false;
    let currentMap: Map | null = null;

    void import("maplibre-gl").then((maplibregl) => {
      if (!active || !container.current) return;
      maplibregl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
      currentMap = new maplibregl.Map({
        container: container.current,
        style: "https://tiles.openfreemap.org/styles/liberty",
        center: [center.lng, center.lat],
        zoom: 15,
      });
      map.current = currentMap;
      currentMap.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      currentMap.on("load", () => active && setMapReady(true));
      userMarker.current = new maplibregl.Marker({ color: "#60a5fa", scale: 0.85 })
        .setLngLat([center.lng, center.lat])
        .setPopup(new maplibregl.Popup({ offset: 24 }).setText("You are here"))
        .addTo(currentMap);
      userMarker.current.getElement().classList.add(styles.userMarker);

      const refreshSpots = async () => {
        if (loading) return;
        loading = true;
        try {
          const spots = await getFreeSpots(center, 800);
          if (!active || !currentMap) return;
          spotMarkers.current.forEach((marker) => marker.remove());
          spotMarkers.current = spots.map((spot) => {
            const marker = new maplibregl.Marker({ color: "#41d58a", scale: 0.75 })
              .setLngLat([spot.lng, spot.lat])
              .setPopup(new maplibregl.Popup({ offset: 20 }).setText(`Free ${spot.ageMinutes} min ago`))
              .addTo(currentMap!);
            marker.getElement().style.opacity = String(Math.max(0.35, 1 - spot.ageMinutes / 30));
            marker.getElement().classList.add(styles.spotMarker);
            return marker;
          });
          setSpotCount(spots.length);
          setSpotError("");
        } catch (error) {
          if (active) setSpotError(error instanceof Error ? error.message : "Could not refresh nearby spots.");
        } finally {
          loading = false;
        }
      };

      void refreshSpots();
      interval = setInterval(refreshSpots, 30_000);
    }).catch((error: unknown) => {
      if (active) setSpotError(error instanceof Error ? error.message : "Could not load the map.");
    });

    return () => {
      active = false;
      if (interval) clearInterval(interval);
      userMarker.current?.remove();
      spotMarkers.current.forEach((marker) => marker.remove());
      recommendationMarkers.current.forEach((marker) => marker.remove());
      carMarker.current?.remove();
      currentMap?.remove();
      map.current = null;
      userMarker.current = null;
    };
  }, [center]);

  useEffect(() => {
    if (!searchOpen || query.trim().length < 3) {
      setPlaces([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      setFlowError("");
      try {
        const params = new URLSearchParams({ q: query.trim(), lat: String(currentPosition.lat), lon: String(currentPosition.lng), limit: "5" });
        const response = await fetch(`https://photon.komoot.io/api/?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Place search is unavailable. Try again.");
        const data = await response.json() as { features?: { properties?: Record<string, string | number | undefined>; geometry?: { coordinates?: [number, number] } }[] };
        if (controller.signal.aborted) return;
        setPlaces((data.features ?? []).flatMap((feature, index) => {
          const coords = feature.geometry?.coordinates;
          if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) return [];
          const properties = feature.properties ?? {};
          const label = [properties.name, properties.street, properties.city, properties.state, properties.country]
            .filter((part): part is string => typeof part === "string" && !!part)
            .filter((part, i, all) => all.indexOf(part) === i)
            .join(", ");
          return [{ id: String(properties.osm_id ?? `${coords[0]}-${coords[1]}-${index}`), label: label || "Unnamed place", lng: coords[0], lat: coords[1] }];
        }));
      } catch (error) {
        if (!controller.signal.aborted) setFlowError(error instanceof Error ? error.message : "Place search failed.");
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchOpen, currentPosition]);

  useEffect(() => {
    if (!mapReady || !map.current) return;
    recommendationMarkers.current.forEach((marker) => marker.remove());
    recommendationMarkers.current = [];
    if (!guidance || !selectedPlace) return;

    let minLng = selectedPlace.lng;
    let maxLng = selectedPlace.lng;
    let minLat = selectedPlace.lat;
    let maxLat = selectedPlace.lat;
    guidance.recommendations.forEach((recommendation) => {
      minLng = Math.min(minLng, recommendation.lng);
      maxLng = Math.max(maxLng, recommendation.lng);
      minLat = Math.min(minLat, recommendation.lat);
      maxLat = Math.max(maxLat, recommendation.lat);
    });
    void import("maplibre-gl").then((maplibregl) => {
      if (!map.current) return;
      recommendationMarkers.current = guidance.recommendations.map((recommendation) => {
        const marker = new maplibregl.Marker({ color: recommendation.kind === "free_spot" ? "#41d58a" : "#f5b942", scale: 0.85 })
          .setLngLat([recommendation.lng, recommendation.lat])
          .setPopup(new maplibregl.Popup({ offset: 22 }).setText(`${recommendation.walkMinutes} min walk · ${recommendation.reason}`))
          .addTo(map.current!);
        marker.getElement().classList.add(styles.recommendationMarker);
        return marker;
      });
      map.current?.fitBounds([[minLng, minLat], [maxLng, maxLat]], { padding: { top: 100, bottom: 300, left: 35, right: 35 }, maxZoom: 15, duration: 700 });
    });
  }, [guidance, selectedPlace, mapReady]);

  useEffect(() => {
    if (!mapReady || !map.current) return;
    const mapInstance = map.current;
    if (flow !== "navigation" || !route) {
      if (mapInstance.getLayer("trip-route")) mapInstance.removeLayer("trip-route");
      if (mapInstance.getSource("trip-route")) mapInstance.removeSource("trip-route");
      return;
    }
    if (mapInstance.getLayer("trip-route")) mapInstance.removeLayer("trip-route");
    if (mapInstance.getSource("trip-route")) mapInstance.removeSource("trip-route");
    mapInstance.addSource("trip-route", { type: "geojson", data: route });
    mapInstance.addLayer({
      id: "trip-route",
      type: "line",
      source: "trip-route",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#42d58a", "line-width": 5, "line-opacity": 0.9 },
    });
    const coordinates = route.geometry.coordinates;
    if (coordinates.length) {
      const longitudes = coordinates.map(([lng]) => lng);
      const latitudes = coordinates.map(([, lat]) => lat);
      mapInstance.fitBounds(
        [[Math.min(...longitudes), Math.min(...latitudes)], [Math.max(...longitudes), Math.max(...latitudes)]],
        { padding: { top: 110, bottom: 150, left: 45, right: 45 }, maxZoom: 16, duration: 850 },
      );
    }
  }, [flow, route, mapReady]);

  useEffect(() => {
    if (!mapReady || !parkedPosition) return;
    let active = true;
    void import("maplibre-gl").then((maplibregl) => {
      if (!active || !map.current) return;
      const icon = document.createElement("div");
      icon.className = styles.carMarker;
      const car = document.createElement("span");
      car.className = styles.carIcon;
      car.textContent = "🚗";
      icon.appendChild(car);
      carMarker.current?.remove();
      carMarker.current = new maplibregl.Marker({ element: icon, anchor: "bottom" })
        .setLngLat([parkedPosition.lng, parkedPosition.lat])
        .setPopup(new maplibregl.Popup({ offset: 22 }).setText("Parked. We’ll remember this."))
        .addTo(map.current);
      map.current.flyTo({ center: [parkedPosition.lng, parkedPosition.lat], zoom: 16, essential: true });
    });
    return () => { active = false; };
  }, [parkedPosition, mapReady]);

  useEffect(() => {
    if (flow !== "navigation" || !tripId || !tripTarget) return;
    let active = true;
    const detector = createDetector({ destination: tripTarget });
    let watchId: number | undefined;
    let wakeLock: WakeLockSentinel | undefined;
    let stopReplay = () => {};

    void navigator.wakeLock?.request("screen").then((lock) => {
      if (active) wakeLock = lock;
      else void lock.release();
    }).catch(() => {});

    const pushSample = (sample: PositionSample) => {
      if (!active) return;
      setCurrentPosition({ lat: sample.lat, lng: sample.lng });
      userMarker.current?.setLngLat([sample.lng, sample.lat]);
      if (!isDemo) map.current?.easeTo({ center: [sample.lng, sample.lat], duration: 400 });
      const event = detector.push(sample);
      if (event?.type === "parked") {
        void park(event.at, event.confidence, tripId).then((saved) => {
          if (!active) return;
          setParkedPosition({ lat: saved.lat, lng: saved.lng });
          setFlow("parked");
        }).catch((error: unknown) => {
          if (active) setFlowError(error instanceof Error ? error.message : "Could not save your parking spot.");
        });
      }
    };

    if (isDemo) {
      void import("@/lib/detection/demo-track.json").then(({ default: track }) => {
        if (active) stopReplay = replayTrack(track, pushSample, 10);
      }).catch((error: unknown) => {
        if (active) setFlowError(error instanceof Error ? error.message : "Could not load the demo drive.");
      });
    } else if (navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(
        ({ coords, timestamp }) => pushSample({
          lat: coords.latitude,
          lng: coords.longitude,
          speed: coords.speed,
          accuracy: coords.accuracy,
          timestamp,
        }),
        (error) => active && setFlowError(error.message || "Location tracking stopped."),
        { enableHighAccuracy: true, maximumAge: 1_000, timeout: 15_000 },
      );
    } else {
      setFlowError("This browser cannot track your location.");
    }

    return () => {
      active = false;
      if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
      stopReplay();
      void wakeLock?.release();
    };
  }, [flow, tripId, tripTarget, isDemo]);

  useEffect(() => {
    if (flow !== "navigation" || !tripTarget) return;
    const controller = new AbortController();
    setRouteLoading(true);
    setFlowError("");
    const url = `https://router.project-osrm.org/route/v1/driving/${currentPosition.lng},${currentPosition.lat};${tripTarget.lng},${tripTarget.lat}?overview=full&geometries=geojson`;
    void fetch(url, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Could not load the driving route.");
      const data = await response.json() as { routes?: { geometry?: { coordinates?: [number, number][] } }[] };
      const coordinates = data.routes?.[0]?.geometry?.coordinates;
      if (!coordinates?.length) throw new Error("No driving route was found.");
      if (!controller.signal.aborted) setRoute({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setFlowError(error instanceof Error ? error.message : "Could not load the driving route.");
    }).finally(() => {
      if (!controller.signal.aborted) setRouteLoading(false);
    });
    return () => controller.abort();
  }, [flow, tripTarget]);

  const findCar = async () => {
    setFindingCar(true);
    setCarMessage("");
    try {
      const parking = await getMyParking();
      if (!parking) {
        setCarMessage("No saved car location yet.");
        return;
      }
      map.current?.flyTo({ center: [parking.lng, parking.lat], zoom: 16, essential: true });
      setCarMessage("Your car is here.");
    } catch (error) {
      setCarMessage(error instanceof Error ? error.message : "Could not find your car.");
    } finally {
      setFindingCar(false);
    }
  };

  const choosePlace = async (place: Place) => {
    setSelectedPlace(place);
    setSearchOpen(false);
    setPlaces([]);
    setGuidance(null);
    setGuidanceLoading(true);
    setFlowError("");
    setFlow("guidance");
    try {
      setGuidance(await getGuidance({ lat: place.lat, lng: place.lng }));
    } catch (error) {
      setFlowError(error instanceof Error ? error.message : "Could not load parking guidance.");
    } finally {
      setGuidanceLoading(false);
    }
  };

  const chooseRecommendation = async (recommendation: Recommendation, index: number) => {
    const target = { lat: recommendation.lat, lng: recommendation.lng };
    setBusyRecommendation(index);
    setFlowError("");
    try {
      const trip = await startTrip(currentPosition, target);
      setTripId(trip.tripId);
      setTripTarget(target);
      setRoute(null);
      setParkedPosition(null);
      if (trip.mustConfirm) {
        setPendingTrip({ id: trip.tripId, target });
        setConfirmation(trip.mustConfirm);
        setFlow("confirm");
      } else {
        setFlow("navigation");
      }
    } catch (error) {
      setFlowError(error instanceof Error ? error.message : "Could not start the trip.");
    } finally {
      setBusyRecommendation(null);
    }
  };

  const answerConfirmation = async (answer: boolean) => {
    if (!confirmation || !pendingTrip) return;
    setBusyRecommendation(-1);
    setFlowError("");
    try {
      await confirmParking(confirmation.parking.id, answer);
      setConfirmation(null);
      setFlow("navigation");
    } catch (error) {
      setFlowError(error instanceof Error ? error.message : "Could not save your answer.");
    } finally {
      setBusyRecommendation(null);
    }
  };

  return (
    <main className={styles.screen}>
      <div ref={container} className={styles.map} aria-label="Map showing your location and nearby free parking" />
      <header className={styles.header}>
        <div className={styles.brand}><span className={styles.brandMark}>R</span><span>RIGHT THERE</span></div>
        <p className={styles.spotCount}>{spotError ? "Spots unavailable" : `${spotCount} nearby spots`}</p>
        {isDemo && <span className={styles.demoBadge}>DEMO</span>}
      </header>

      {flow === "home" && (
        <>
          <button className={styles.searchButton} onClick={() => setSearchOpen(true)}>Where are you going?</button>
          {searchOpen && (
            <section className={styles.searchPanel} aria-label="Search destinations">
              <div className={styles.searchRow}>
                <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search a place" aria-label="Search a destination" />
                <button onClick={() => { setSearchOpen(false); setQuery(""); }}>Close</button>
              </div>
              {searching && <p className={styles.searchHint}>Searching places…</p>}
              {!searching && query.trim().length >= 3 && places.length === 0 && !flowError && <p className={styles.searchHint}>No places found.</p>}
              {places.map((place) => <button key={place.id} className={styles.placeResult} onClick={() => void choosePlace(place)}>{place.label}</button>)}
              {flowError && <p className={styles.panelError} role="alert">{flowError}</p>}
            </section>
          )}
          <button className={styles.carButton} onClick={() => void findCar()} disabled={findingCar}>
            {findingCar ? "Finding your car…" : "Where’s my car?"}
          </button>
          {carMessage && <p className={styles.message} role="status">{carMessage}</p>}
        </>
      )}

      {flow === "guidance" && (
        <section className={styles.sheet} aria-label="Parking guidance" aria-live="polite">
          <div className={styles.sheetTop}>
            <span className={styles.modeBadge}>{guidance?.mode ?? "finding"}</span>
            <button className={styles.textButton} onClick={() => { setFlow("home"); setSearchOpen(true); setQuery(selectedPlace?.label ?? ""); }}>Change</button>
          </div>
          <p className={styles.destinationLabel}>{selectedPlace?.label}</p>
          <h2>{guidance?.message ?? (guidanceLoading ? "Finding a place to park…" : "Parking guidance")}</h2>
          {guidance?.recommendations.length === 0 && <p className={styles.searchHint}>No recommendations for this destination yet.</p>}
          <div className={styles.recommendations}>
            {guidance?.recommendations.map((recommendation, index) => (
              <article className={styles.recommendation} key={`${recommendation.lat}-${recommendation.lng}-${index}`}>
                <div><strong>{recommendation.walkMinutes} min walk</strong><p>{recommendation.reason}</p></div>
                <button className={styles.navigateButton} onClick={() => void chooseRecommendation(recommendation, index)} disabled={busyRecommendation !== null}>
                  {busyRecommendation === index ? "Starting…" : "Navigate"}
                </button>
              </article>
            ))}
          </div>
          {flowError && <p className={styles.panelError} role="alert">{flowError}</p>}
        </section>
      )}

      {flow === "confirm" && confirmation && (
        <section className={styles.blockingOverlay} role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className={styles.confirmCard}>
            <span className={styles.eyebrow}>QUICK PARKING CHECK</span>
            <h1 id="confirm-title">{confirmation.question === "parked_here" ? "Did you park here?" : "Did you move your car from here?"}</h1>
            <p className={styles.copy}>This helps keep parking information accurate for everyone.</p>
            <div className={styles.answerButtons}>
              <button className={styles.navigateButton} onClick={() => void answerConfirmation(true)} disabled={busyRecommendation !== null}>Yes</button>
              <button className={styles.answerNo} onClick={() => void answerConfirmation(false)} disabled={busyRecommendation !== null}>No</button>
            </div>
            {flowError && <p className={styles.panelError} role="alert">{flowError}</p>}
          </div>
        </section>
      )}

      {flow === "navigation" && (
        <section className={styles.navCard} aria-live="polite">
          <span className={styles.navLabel}>{isDemo ? "DEMO DRIVE" : "NAVIGATING"}</span>
          <strong>{routeLoading ? "Finding your route…" : "Follow the route to your parking spot"}</strong>
          <p>Keep Right There open. We’ll remember where you park.</p>
          {flowError && <p className={styles.panelError} role="alert">{flowError}</p>}
        </section>
      )}

      {flow === "parked" && (
        <section className={styles.parkedCard} aria-live="polite">
          <span className={styles.parkedIcon}>🚗</span>
          <div><strong>Parked. We’ll remember this.</strong><p>Your spot has been saved.</p></div>
          <button className={styles.textButton} onClick={() => { setFlow("home"); setGuidance(null); setRoute(null); }}>Done</button>
        </section>
      )}

      {flowError && flow === "home" && !searchOpen && <p className={styles.error} role="status">{flowError}</p>}
      {spotError && <p className={styles.error} role="status">{spotError}</p>}
    </main>
  );
}
